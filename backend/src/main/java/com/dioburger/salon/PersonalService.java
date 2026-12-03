package com.dioburger.salon;

import com.dioburger.exception.NotFoundException;
import com.dioburger.model.dto.JwtResponseDTO;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Usuario;
import com.dioburger.model.enums.Rol;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.UsuarioRepository;
import com.dioburger.security.JwtTokenProvider;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Personal del local e ingreso con PIN (ADR-023).
 *
 * <ul>
 *   <li>El admin del local ve a su personal (mozo, mostrador y cocina) y le define o quita el
 *       PIN a los que pueden usarlo: <b>MOZO</b> y <b>MOSTRADOR</b>, que comparten el celular o
 *       la tablet del salón.</li>
 *   <li>El PIN tiene de 4 a 6 dígitos, se guarda con BCrypt como la contraseña y no se repite
 *       dentro del local: es lo que identifica al mozo.</li>
 *   <li>{@code POST /api/auth/pin} recibe el teléfono del local y el PIN y devuelve el mismo JWT
 *       que el login normal. El límite de intentos lo aplica el controller
 *       ({@code PinAttemptService}).</li>
 * </ul>
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class PersonalService {

    /** Roles que ve el admin en "Personal". */
    static final Set<Rol> ROLES_PERSONAL = Set.of(Rol.ROLE_MOZO, Rol.ROLE_MOSTRADOR, Rol.ROLE_COCINA);

    /** Roles que pueden entrar con PIN. */
    static final Set<Rol> ROLES_CON_PIN = Set.of(Rol.ROLE_MOZO, Rol.ROLE_MOSTRADOR);

    private static final Pattern FORMATO_PIN = Pattern.compile("\\d{4,6}");

    /** El PIN ya lo usa otra persona del local → 409. */
    public static class PinRepetidoException extends RuntimeException {
        public PinRepetidoException(String message) {
            super(message);
        }
    }

    private final UsuarioRepository usuarioRepository;
    private final LocalRepository localRepository;
    private final PasswordEncoder passwordEncoder;
    private final UserDetailsService userDetailsService;
    private final JwtTokenProvider jwtTokenProvider;

    // ==================== Personal (admin) ====================

    /** Mozos, mostrador y cocina del local, por nombre de usuario. */
    @Transactional(readOnly = true)
    public List<PersonalDTO.Persona> listar(Local local) {
        return usuarioRepository.findByLocal(local).stream()
                .filter(u -> ROLES_PERSONAL.contains(u.getRol()))
                .sorted(Comparator.comparing(Usuario::getUsername, String.CASE_INSENSITIVE_ORDER))
                .map(PersonalService::persona)
                .toList();
    }

    /**
     * Define (o cambia) el PIN de una persona del local.
     *
     * @throws IllegalArgumentException el PIN no tiene de 4 a 6 dígitos o el rol no usa PIN (400)
     * @throws NotFoundException        el usuario no existe o es de otro local (404)
     * @throws PinRepetidoException     otra persona del local ya tiene ese PIN (409)
     */
    @Transactional
    public PersonalDTO.Persona definirPin(Local local, Long usuarioId, String pin) {
        if (pin == null || !FORMATO_PIN.matcher(pin).matches()) {
            throw new IllegalArgumentException("El PIN tiene que tener de 4 a 6 números");
        }
        Usuario usuario = buscarDelLocal(local, usuarioId);
        if (!ROLES_CON_PIN.contains(usuario.getRol())) {
            throw new IllegalArgumentException("Solo los mozos y el mostrador entran con PIN");
        }
        boolean repetido = usuarioRepository.findByLocal(local).stream()
                .filter(u -> !u.getId().equals(usuario.getId()))
                .filter(u -> u.getPinHash() != null)
                .anyMatch(u -> passwordEncoder.matches(pin, u.getPinHash()));
        if (repetido) {
            throw new PinRepetidoException("Ese PIN ya lo usa otra persona del local. Elegí otro.");
        }
        usuario.setPinHash(passwordEncoder.encode(pin));
        usuarioRepository.save(usuario);
        log.info("🔢 PIN definido para {} (local {})", usuario.getUsername(), local.getId());
        return persona(usuario);
    }

    /**
     * Quita el PIN: esa persona vuelve a entrar solo con usuario y contraseña.
     *
     * @throws NotFoundException el usuario no existe o es de otro local (404)
     */
    @Transactional
    public PersonalDTO.Persona quitarPin(Local local, Long usuarioId) {
        Usuario usuario = buscarDelLocal(local, usuarioId);
        usuario.setPinHash(null);
        usuarioRepository.save(usuario);
        log.info("🔢 PIN quitado a {} (local {})", usuario.getUsername(), local.getId());
        return persona(usuario);
    }

    // ==================== Ingreso con PIN ====================

    /**
     * Ingreso con el PIN de una persona del local. Cualquier falla (local inexistente, formato
     * inválido, PIN que no es de nadie o de un rol sin PIN) es la misma
     * {@link BadCredentialsException}: no se revela si el local o el PIN existen.
     */
    @Transactional(readOnly = true)
    public JwtResponseDTO ingresarConPin(String telefonoLocal, String pin) {
        if (telefonoLocal == null || telefonoLocal.isBlank() || pin == null || !FORMATO_PIN.matcher(pin).matches()) {
            throw new BadCredentialsException("PIN incorrecto");
        }
        Local local = localRepository.findByTelefono(telefonoLocal.trim())
                .orElseThrow(() -> new BadCredentialsException("PIN incorrecto"));
        Usuario usuario = usuarioRepository.findByLocal(local).stream()
                .filter(u -> ROLES_CON_PIN.contains(u.getRol()))
                .filter(u -> u.getPinHash() != null)
                .filter(u -> passwordEncoder.matches(pin, u.getPinHash()))
                .findFirst()
                .orElseThrow(() -> new BadCredentialsException("PIN incorrecto"));

        UserDetails userDetails = userDetailsService.loadUserByUsername(usuario.getUsername());
        String token = jwtTokenProvider.generateToken(userDetails);
        log.info("🔢 Ingreso con PIN de {} (local {})", usuario.getUsername(), local.getId());
        return JwtResponseDTO.builder()
                .token(token)
                .type("Bearer")
                .username(usuario.getUsername())
                .rol(usuario.getRol().name())
                .telefonoLocal(local.getTelefono())
                .nombreLocal(local.getNombre())
                .build();
    }

    // ==================== Internos ====================

    /** Persona del personal del local; de otro local, inexistente o de otro rol → 404. */
    private Usuario buscarDelLocal(Local local, Long usuarioId) {
        Usuario usuario = usuarioRepository.findById(usuarioId).orElse(null);
        if (usuario == null || usuario.getLocal() == null || !usuario.getLocal().getId().equals(local.getId())
                || !ROLES_PERSONAL.contains(usuario.getRol())) {
            throw new NotFoundException("Usuario " + usuarioId + " no encontrado");
        }
        return usuario;
    }

    private static PersonalDTO.Persona persona(Usuario usuario) {
        return new PersonalDTO.Persona(usuario.getId(), usuario.getUsername(), usuario.getRol().name(),
                ROLES_CON_PIN.contains(usuario.getRol()), usuario.getPinHash() != null);
    }
}
