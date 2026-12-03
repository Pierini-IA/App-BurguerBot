package com.dioburger.salon;

import com.dioburger.controller.BaseController;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Personal del local y su PIN (ADR-023). ADMIN y SUPERADMIN (con {@code telefonoLocal}); el
 * local lo fija {@code TenantGuard} y un usuario de otro local se responde 404.
 *
 * <ul>
 *   <li>GET    /api/admin/personal — mozos, mostrador y cocina del local</li>
 *   <li>PUT    /api/admin/personal/{id}/pin — {@code {"pin": "1234"}}: define o cambia el PIN</li>
 *   <li>DELETE /api/admin/personal/{id}/pin — quita el PIN</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/admin/personal")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('ADMIN', 'SUPERADMIN')")
public class PersonalController extends BaseController {

    private final PersonalService personalService;

    @GetMapping
    public ResponseEntity<List<PersonalDTO.Persona>> listar(@RequestParam(required = false) String telefonoLocal) {
        return ResponseEntity.ok(personalService.listar(obtenerLocal(telefonoLocal)));
    }

    @PutMapping("/{id}/pin")
    public ResponseEntity<PersonalDTO.Persona> definirPin(@PathVariable Long id,
                                                          @RequestParam(required = false) String telefonoLocal,
                                                          @RequestBody PersonalDTO.DefinirPin cuerpo) {
        return ResponseEntity.ok(personalService.definirPin(obtenerLocal(telefonoLocal), id, cuerpo.pin()));
    }

    @DeleteMapping("/{id}/pin")
    public ResponseEntity<PersonalDTO.Persona> quitarPin(@PathVariable Long id,
                                                         @RequestParam(required = false) String telefonoLocal) {
        return ResponseEntity.ok(personalService.quitarPin(obtenerLocal(telefonoLocal), id));
    }

    /** PIN repetido dentro del local → 409, con el mismo formato que el resto de los errores. */
    @ExceptionHandler(PersonalService.PinRepetidoException.class)
    public ResponseEntity<Map<String, Object>> pinRepetido(PersonalService.PinRepetidoException ex) {
        Map<String, Object> cuerpo = new LinkedHashMap<>();
        cuerpo.put("timestamp", LocalDateTime.now());
        cuerpo.put("status", HttpStatus.CONFLICT.value());
        cuerpo.put("error", "PIN Repetido");
        cuerpo.put("message", ex.getMessage());
        return ResponseEntity.status(HttpStatus.CONFLICT).body(cuerpo);
    }
}
