package com.dioburger.salon;

import com.dioburger.exception.NotFoundException;
import com.dioburger.model.dto.JwtResponseDTO;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Usuario;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.UsuarioRepository;
import com.dioburger.security.JwtTokenProvider;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * ADR-023 — personal del local y PIN, contra Postgres real con el seed demo. Cada test corre en
 * una transacción que se revierte.
 */
@SpringBootTest
@Transactional
class PersonalServiceIntegrationTest {

    static final String TEL_PALERMO = "+5491187654321";
    static final String TEL_RECOLETA = "+5491198765432";

    @Autowired PersonalService personalService;
    @Autowired LocalRepository localRepository;
    @Autowired UsuarioRepository usuarioRepository;
    @Autowired JwtTokenProvider jwt;
    @Autowired EntityManager em;

    Local palermo;
    Local recoleta;
    Usuario mozo;
    Usuario mostrador;
    Usuario cocina;
    Usuario admin;
    Usuario mozoRecoleta;

    @BeforeEach
    void setUp() {
        palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        recoleta = localRepository.findByTelefono(TEL_RECOLETA).orElseThrow();
        mozo = usuarioRepository.findByUsername("mozo_palermo").orElseThrow();
        mostrador = usuarioRepository.findByUsername("mostrador_palermo").orElseThrow();
        cocina = usuarioRepository.findByUsername("cocina_palermo").orElseThrow();
        admin = usuarioRepository.findByUsername("admin_palermo").orElseThrow();
        mozoRecoleta = usuarioRepository.findByUsername("mozo_recoleta").orElseThrow();
    }

    Usuario recargar(Usuario u) {
        em.flush();
        em.clear();
        return usuarioRepository.findById(u.getId()).orElseThrow();
    }

    @Test
    @DisplayName("Personal: mozo, mostrador y cocina del local (sin el admin ni otros locales), con puedePin y tienePin")
    void listarPersonal() {
        List<PersonalDTO.Persona> personal = personalService.listar(palermo);

        assertThat(personal).extracting(PersonalDTO.Persona::username)
                .contains("mozo_palermo", "mostrador_palermo", "cocina_palermo")
                .doesNotContain("admin_palermo", "mozo_recoleta", "superadmin");
        assertThat(personal).filteredOn(p -> p.username().equals("cocina_palermo")).singleElement()
                .satisfies(p -> {
                    assertThat(p.rol()).isEqualTo("ROLE_COCINA");
                    assertThat(p.puedePin()).isFalse();
                    assertThat(p.tienePin()).isFalse();
                });
        assertThat(personal).filteredOn(p -> p.username().equals("mozo_palermo")).singleElement()
                .satisfies(p -> assertThat(p.puedePin()).isTrue());
    }

    @Test
    @DisplayName("Definir PIN: se guarda hasheado (BCrypt), tienePin pasa a true y quitarlo lo vuelve a null")
    void definirYQuitarPin() {
        PersonalDTO.Persona conPin = personalService.definirPin(palermo, mozo.getId(), "4821");
        assertThat(conPin.tienePin()).isTrue();

        Usuario guardado = recargar(mozo);
        assertThat(guardado.getPinHash()).isNotBlank().isNotEqualTo("4821").startsWith("$2");

        PersonalDTO.Persona sinPin = personalService.quitarPin(palermo, mozo.getId());
        assertThat(sinPin.tienePin()).isFalse();
        assertThat(recargar(mozo).getPinHash()).isNull();
    }

    @Test
    @DisplayName("Definir PIN: formato inválido o rol sin PIN → 400; usuario de otro local, admin o inexistente → 404")
    void definirPinValidaciones() {
        for (String invalido : new String[]{null, "", "123", "1234567", "12a4", " 1234"}) {
            assertThatThrownBy(() -> personalService.definirPin(palermo, mozo.getId(), invalido))
                    .isInstanceOf(IllegalArgumentException.class);
        }
        assertThatThrownBy(() -> personalService.definirPin(palermo, cocina.getId(), "1234"))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("mozos");
        assertThatThrownBy(() -> personalService.definirPin(palermo, mozoRecoleta.getId(), "1234"))
                .isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> personalService.definirPin(palermo, admin.getId(), "1234"))
                .isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> personalService.definirPin(palermo, 999_999_999L, "1234"))
                .isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> personalService.quitarPin(palermo, mozoRecoleta.getId()))
                .isInstanceOf(NotFoundException.class);
        assertThat(recargar(mozo).getPinHash()).isNull();
    }

    @Test
    @DisplayName("Un PIN no se repite dentro del local (409), pero sí puede repetirse en otro local")
    void pinUnicoPorLocal() {
        personalService.definirPin(palermo, mozo.getId(), "5555");
        assertThatThrownBy(() -> personalService.definirPin(palermo, mostrador.getId(), "5555"))
                .isInstanceOf(PersonalService.PinRepetidoException.class);
        // Volver a ponerle el mismo PIN a la misma persona no es repetirlo
        assertThat(personalService.definirPin(palermo, mozo.getId(), "5555").tienePin()).isTrue();
        // Otro local, mismo PIN: sí
        assertThat(personalService.definirPin(recoleta, mozoRecoleta.getId(), "5555").tienePin()).isTrue();
    }

    @Test
    @DisplayName("Ingreso con PIN: devuelve el JWT del usuario con su rol y su local")
    void ingresarConPin() {
        personalService.definirPin(palermo, mozo.getId(), "2468");
        personalService.definirPin(palermo, mostrador.getId(), "1357");
        em.flush();

        JwtResponseDTO deMozo = personalService.ingresarConPin(" " + TEL_PALERMO + " ", "2468");
        assertThat(deMozo.getUsername()).isEqualTo("mozo_palermo");
        assertThat(deMozo.getRol()).isEqualTo("ROLE_MOZO");
        assertThat(deMozo.getTelefonoLocal()).isEqualTo(TEL_PALERMO);
        assertThat(deMozo.getNombreLocal()).isEqualTo(palermo.getNombre());
        assertThat(deMozo.getType()).isEqualTo("Bearer");
        assertThat(jwt.extractUsername(deMozo.getToken())).isEqualTo("mozo_palermo");

        assertThat(personalService.ingresarConPin(TEL_PALERMO, "1357").getRol()).isEqualTo("ROLE_MOSTRADOR");
    }

    @Test
    @DisplayName("Ingreso con PIN: PIN ajeno, de otro local, local inexistente o formato inválido → siempre la misma BadCredentials")
    void ingresarConPinFalla() {
        personalService.definirPin(palermo, mozo.getId(), "2468");
        em.flush();

        assertThatThrownBy(() -> personalService.ingresarConPin(TEL_PALERMO, "1111"))
                .isInstanceOf(BadCredentialsException.class).hasMessage("PIN incorrecto");
        assertThatThrownBy(() -> personalService.ingresarConPin(TEL_RECOLETA, "2468"))
                .isInstanceOf(BadCredentialsException.class).hasMessage("PIN incorrecto");
        assertThatThrownBy(() -> personalService.ingresarConPin("+5490000000000", "2468"))
                .isInstanceOf(BadCredentialsException.class).hasMessage("PIN incorrecto");
        assertThatThrownBy(() -> personalService.ingresarConPin(TEL_PALERMO, "24"))
                .isInstanceOf(BadCredentialsException.class).hasMessage("PIN incorrecto");
        assertThatThrownBy(() -> personalService.ingresarConPin(null, "2468"))
                .isInstanceOf(BadCredentialsException.class).hasMessage("PIN incorrecto");
    }

    @Test
    @DisplayName("Ingreso con PIN: un rol que no usa PIN no entra aunque tenga un hash cargado")
    void soloMozoYMostradorEntranConPin() {
        cocina.setPinHash(new org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder().encode("9999"));
        usuarioRepository.saveAndFlush(cocina);

        assertThatThrownBy(() -> personalService.ingresarConPin(TEL_PALERMO, "9999"))
                .isInstanceOf(BadCredentialsException.class);
    }
}
