package com.dioburger.mail;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.LocalDateTime;

/**
 * Registro de un email transaccional ({@code email_envios}, V14). Se inserta con
 * {@code ON CONFLICT (dedupe_key) DO NOTHING} desde {@link EmailService}; esta entidad se usa
 * para leer y actualizar el estado.
 */
@Entity
@Table(name = "email_envios")
@Getter
@Setter
@NoArgsConstructor
public class EmailEnvio {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String destinatario;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 40)
    private TipoEmail tipo;

    @Column(nullable = false)
    private String asunto;

    @Column(name = "dedupe_key", nullable = false, length = 200, unique = true)
    private String dedupeKey;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private EstadoEmail estado;

    @Column(nullable = false)
    private Integer intentos;

    @Column(name = "ultimo_error", length = 1000)
    private String ultimoError;

    @Column(name = "cuerpo_html", columnDefinition = "TEXT")
    private String cuerpoHtml;

    @Column(name = "cuerpo_texto", columnDefinition = "TEXT")
    private String cuerpoTexto;

    @Column(name = "creado_en", nullable = false)
    private LocalDateTime creadoEn;

    @Column(name = "actualizado_en", nullable = false)
    private LocalDateTime actualizadoEn;

    @Column(name = "enviado_en")
    private LocalDateTime enviadoEn;
}
