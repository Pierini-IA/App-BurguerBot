package com.dioburger.mail;

import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Usuario;
import com.dioburger.model.enums.Rol;
import com.dioburger.repository.UsuarioRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Resuelve a quién avisar de algo de un local (ADR-014): el email de contacto del local y/o
 * los usuarios ADMIN del local que tienen email. Las direcciones repetidas se mandan una vez.
 *
 * <p>Cada destinatario lleva una {@code clave} corta y estable ({@code local} o {@code u{id}})
 * que va en la {@code dedupe_key} en lugar del email: la columna tiene 200 caracteres y un
 * email puede tener 255.
 */
@Component
@RequiredArgsConstructor
public class DestinatariosLocal {

    /** Destinatario de un aviso: clave para el dedupe y dirección. */
    public record Destinatario(String clave, String email) {
    }

    private final UsuarioRepository usuarioRepository;

    /** Email del local + ADMIN con email (para stock bajo y resúmenes). */
    public List<Destinatario> localYAdmins(Local local) {
        List<Destinatario> lista = new ArrayList<>();
        Set<String> vistos = new HashSet<>();
        agregar(lista, vistos, "local", local.getEmail());
        for (Usuario u : admins(local)) {
            agregar(lista, vistos, "u" + u.getId(), u.getEmail());
        }
        return lista;
    }

    /**
     * Errores del bot (ADR-015): los ADMIN con email <b>y</b> el email del local. Si una dirección
     * se repite (p. ej. el ADMIN usa el mismo email que el local) sale una sola vez, con la
     * clave del ADMIN.
     */
    public List<Destinatario> erroresBot(Local local) {
        List<Destinatario> lista = new ArrayList<>();
        Set<String> vistos = new HashSet<>();
        for (Usuario u : admins(local)) {
            agregar(lista, vistos, "u" + u.getId(), u.getEmail());
        }
        agregar(lista, vistos, "local", local.getEmail());
        return lista;
    }

    /**
     * Solo los ADMIN con email (errores del bot: es un aviso técnico para quien administra).
     * Si ningún ADMIN tiene email, cae al email del local para que el aviso no se pierda.
     */
    public List<Destinatario> admins(Local local, boolean caerAlLocal) {
        List<Destinatario> lista = new ArrayList<>();
        Set<String> vistos = new HashSet<>();
        for (Usuario u : admins(local)) {
            agregar(lista, vistos, "u" + u.getId(), u.getEmail());
        }
        if (lista.isEmpty() && caerAlLocal) {
            agregar(lista, vistos, "local", local.getEmail());
        }
        return lista;
    }

    private List<Usuario> admins(Local local) {
        return usuarioRepository.findByLocal(local).stream()
                .filter(u -> u.getRol() == Rol.ROLE_ADMIN)
                .sorted(Comparator.comparing(Usuario::getId))
                .toList();
    }

    private static void agregar(List<Destinatario> lista, Set<String> vistos, String clave, String email) {
        if (email == null || email.isBlank()) {
            return;
        }
        String normalizado = email.trim().toLowerCase(Locale.ROOT);
        if (vistos.add(normalizado)) {
            lista.add(new Destinatario(clave, normalizado));
        }
    }
}
