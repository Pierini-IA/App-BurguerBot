package com.dioburger.exception;

import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.validation.FieldError;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.Map;

/**
 * Manejador global de excepciones para todos los controladores REST.
 * Centraliza el manejo de errores y proporciona respuestas consistentes.
 * 
 * @author Dio Burger Team
 * @version 1.0.0
 */
@RestControllerAdvice
@Slf4j
public class GlobalExceptionHandler {

    /**
     * Maneja excepciones de recursos no encontrados.
     */
    @ExceptionHandler(NotFoundException.class)
    public ResponseEntity<ErrorResponse> handleNotFoundException(NotFoundException ex) {
        log.warn("❌ Recurso no encontrado: {}", ex.getMessage());
        
        ErrorResponse error = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.NOT_FOUND.value())
                .error("Not Found")
                .message(ex.getMessage())
                .build();
        
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(error);
    }

    /**
     * Maneja excepciones de stock insuficiente.
     */
    @ExceptionHandler(StockInsuficienteException.class)
    public ResponseEntity<ErrorResponse> handleStockInsuficienteException(StockInsuficienteException ex) {
        log.warn("⚠️ Stock insuficiente: {}", ex.getMessage());
        
        ErrorResponse error = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.BAD_REQUEST.value())
                .error("Stock Insuficiente")
                .message(ex.getMessage())
                .build();
        
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(error);
    }

    /**
     * Maneja excepciones de horarios no disponibles.
     */
    @ExceptionHandler(HorarioNoDisponibleException.class)
    public ResponseEntity<ErrorResponse> handleHorarioNoDisponibleException(HorarioNoDisponibleException ex) {
        log.warn("⚠️ Horario no disponible: {}", ex.getMessage());
        
        ErrorResponse error = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.BAD_REQUEST.value())
                .error("Horario No Disponible")
                .message(ex.getMessage())
                .build();
        
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(error);
    }

    /**
     * Maneja excepciones de pedidos duplicados.
     */
    @ExceptionHandler(PedidoDuplicadoException.class)
    public ResponseEntity<ErrorResponse> handlePedidoDuplicadoException(PedidoDuplicadoException ex) {
        log.warn("⚠️ Pedido duplicado: {}", ex.getMessage());
        
        ErrorResponse error = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.CONFLICT.value())
                .error("Pedido Duplicado")
                .message(ex.getMessage())
                .build();
        
        return ResponseEntity.status(HttpStatus.CONFLICT).body(error);
    }

    /**
     * Maneja excepciones de reservas duplicadas.
     */
    @ExceptionHandler(ReservaDuplicadaException.class)
    public ResponseEntity<ErrorResponse> handleReservaDuplicadaException(ReservaDuplicadaException ex) {
        log.warn("⚠️ Reserva duplicada: {}", ex.getMessage());
        
        ErrorResponse error = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.CONFLICT.value())
                .error("Reserva Duplicada")
                .message(ex.getMessage())
                .build();
        
        return ResponseEntity.status(HttpStatus.CONFLICT).body(error);
    }

    /**
     * Maneja excepciones de cancelaciones no permitidas.
     */
    @ExceptionHandler(CancelacionNoPermitidaException.class)
    public ResponseEntity<ErrorResponse> handleCancelacionNoPermitidaException(CancelacionNoPermitidaException ex) {
        log.warn("⚠️ Cancelación no permitida: {}", ex.getMessage());
        
        ErrorResponse error = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.BAD_REQUEST.value())
                .error("Cancelación No Permitida")
                .message(ex.getMessage())
                .build();
        
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(error);
    }

    /**
     * Transición de estado inexistente o pedido en un estado que no admite la operación (ADR-007).
     */
    @ExceptionHandler(EstadoPedidoInvalidoException.class)
    public ResponseEntity<ErrorResponse> handleEstadoPedidoInvalido(EstadoPedidoInvalidoException ex) {
        log.warn("⚠️ Estado de pedido inválido: {}", ex.getMessage());

        ErrorResponse error = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.CONFLICT.value())
                .error("Transición De Estado Inválida")
                .message(ex.getMessage())
                .build();

        return ResponseEntity.status(HttpStatus.CONFLICT).body(error);
    }

    /**
     * Mesa del salón en un estado que no admite la operación (ADR-019): 409.
     */
    @ExceptionHandler(MesaOcupadaException.class)
    public ResponseEntity<ErrorResponse> handleMesaOcupada(MesaOcupadaException ex) {
        log.warn("⚠️ Operación de salón en conflicto: {}", ex.getMessage());
        return error(HttpStatus.CONFLICT, "Estado De Mesa Inválido", ex.getMessage());
    }

    /**
     * Reserva en un estado que no admite la operación (ADR-012).
     */
    @ExceptionHandler(EstadoReservaInvalidoException.class)
    public ResponseEntity<ErrorResponse> handleEstadoReservaInvalido(EstadoReservaInvalidoException ex) {
        log.warn("⚠️ Estado de reserva inválido: {}", ex.getMessage());

        ErrorResponse error = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.CONFLICT.value())
                .error("Estado De Reserva Inválido")
                .message(ex.getMessage())
                .build();

        return ResponseEntity.status(HttpStatus.CONFLICT).body(error);
    }

    /**
     * Conversación del inbox en un estado que no admite la operación (ADR-013): responder
     * sin haberla tomado o tomar una que atiende otra persona.
     */
    @ExceptionHandler(EstadoConversacionInvalidoException.class)
    public ResponseEntity<ErrorResponse> handleEstadoConversacionInvalido(EstadoConversacionInvalidoException ex) {
        log.warn("⚠️ Estado de conversación inválido: {}", ex.getMessage());
        return error(HttpStatus.CONFLICT, "Estado De Conversación Inválido", ex.getMessage());
    }

    /**
     * Tope diario del simulador del bot (ADR-015).
     */
    @ExceptionHandler(LimiteSimulacionException.class)
    public ResponseEntity<ErrorResponse> handleLimiteSimulacion(LimiteSimulacionException ex) {
        log.info("🧪 Tope diario del simulador: {}", ex.getMessage());
        return error(HttpStatus.TOO_MANY_REQUESTS, "Too Many Requests", ex.getMessage());
    }

    /**
     * Transición válida pero el rol no tiene permiso para ejecutarla (ADR-007).
     */
    @ExceptionHandler(TransicionNoPermitidaException.class)
    public ResponseEntity<ErrorResponse> handleTransicionNoPermitida(TransicionNoPermitidaException ex) {
        log.warn("🚫 Transición no permitida: {}", ex.getMessage());

        ErrorResponse error = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.FORBIDDEN.value())
                .error("Forbidden")
                .message(ex.getMessage())
                .build();

        return ResponseEntity.status(HttpStatus.FORBIDDEN).body(error);
    }

    /**
     * Maneja errores de validación de datos (anotaciones @Valid).
     */
    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ErrorResponse> handleValidationException(MethodArgumentNotValidException ex) {
        Map<String, String> errors = new HashMap<>();
        
        ex.getBindingResult().getAllErrors().forEach(error -> {
            String fieldName = ((FieldError) error).getField();
            String errorMessage = error.getDefaultMessage();
            errors.put(fieldName, errorMessage);
        });

        log.warn("⚠️ Error de validación: {}", errors);
        
        ErrorResponse error = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.BAD_REQUEST.value())
                .error("Validation Error")
                .message("Datos inválidos")
                .validationErrors(errors)
                .build();
        
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(error);
    }

    /**
     * Maneja excepciones de acceso denegado (seguridad).
     */
    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ErrorResponse> handleAccessDeniedException(AccessDeniedException ex) {
        log.warn("🚫 Acceso denegado: {}", ex.getMessage());
        
        ErrorResponse error = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.FORBIDDEN.value())
                .error("Forbidden")
                .message("No tienes permisos para acceder a este recurso")
                .build();
        
        return ResponseEntity.status(HttpStatus.FORBIDDEN).body(error);
    }

    /**
     * Maneja excepciones genéricas de IllegalArgumentException.
     */
    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<ErrorResponse> handleIllegalArgumentException(IllegalArgumentException ex) {
        log.warn("⚠️ Argumento inválido: {}", ex.getMessage());
        
        ErrorResponse error = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.BAD_REQUEST.value())
                .error("Bad Request")
                .message(ex.getMessage())
                .build();
        
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(error);
    }

    /**
     * Errores del cliente que Spring lanza antes de llegar al controller: body ilegible,
     * Content-Type no soportado, parámetro faltante o de tipo incorrecto. Son 4xx, no 500.
     */
    @ExceptionHandler({
            org.springframework.http.converter.HttpMessageNotReadableException.class,
            org.springframework.web.bind.MissingServletRequestParameterException.class,
            org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class
    })
    public ResponseEntity<ErrorResponse> handleRequestMalformado(Exception ex) {
        log.warn("Request mal formado: {}", ex.getMessage());
        return error(HttpStatus.BAD_REQUEST, "Bad Request", "El request es inválido o le faltan datos");
    }

    /**
     * Una constraint de la base (único, FK) que se escapó de las validaciones del service: es un
     * conflicto con datos existentes, no un error interno. Red de seguridad, no el camino normal.
     */
    @ExceptionHandler(org.springframework.dao.DataIntegrityViolationException.class)
    public ResponseEntity<ErrorResponse> handleDataIntegrity(org.springframework.dao.DataIntegrityViolationException ex) {
        log.warn("Conflicto de integridad de datos: {}", ex.getMostSpecificCause().getMessage());
        return error(HttpStatus.CONFLICT, "Conflict", "El dato ya existe o está en uso por otro registro");
    }

    /** Ruta que no existe (ni controller ni recurso estático): 404, no 500. */
    @ExceptionHandler({
            org.springframework.web.servlet.resource.NoResourceFoundException.class,
            org.springframework.web.servlet.NoHandlerFoundException.class
    })
    public ResponseEntity<ErrorResponse> handleRutaInexistente(Exception ex) {
        log.debug("Ruta inexistente: {}", ex.getMessage());
        return error(HttpStatus.NOT_FOUND, "Not Found", "La ruta no existe");
    }

    /** Ruta existente con un método HTTP que no admite: 405, no 500. */
    @ExceptionHandler(org.springframework.web.HttpRequestMethodNotSupportedException.class)
    public ResponseEntity<ErrorResponse> handleMetodoNoSoportado(org.springframework.web.HttpRequestMethodNotSupportedException ex) {
        return error(HttpStatus.METHOD_NOT_ALLOWED, "Method Not Allowed", "Método " + ex.getMethod() + " no admitido en esta ruta");
    }

    @ExceptionHandler(org.springframework.web.HttpMediaTypeNotSupportedException.class)
    public ResponseEntity<ErrorResponse> handleMediaType(org.springframework.web.HttpMediaTypeNotSupportedException ex) {
        return error(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "Unsupported Media Type", ex.getMessage());
    }

    private static ResponseEntity<ErrorResponse> error(HttpStatus status, String error, String mensaje) {
        return ResponseEntity.status(status).body(ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(status.value())
                .error(error)
                .message(mensaje)
                .build());
    }

    /**
     * Plan inactivo o vencido: mismo 402 que una feature fuera del plan.
     */
    @ExceptionHandler(PlanInactivoException.class)
    public ResponseEntity<ErrorResponse> handlePlanInactivo(PlanInactivoException ex) {
        log.warn("🔒 Plan inactivo: {}", ex.getMessage());
        ErrorResponse error = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.PAYMENT_REQUIRED.value())
                .error("Plan Inactive")
                .message(ex.getMessage())
                .build();
        return ResponseEntity.status(HttpStatus.PAYMENT_REQUIRED).body(error);
    }

    /**
     * Maneja excepciones de feature no disponible en el plan.
     */
    @ExceptionHandler(FeatureNotAvailableException.class)
    public ResponseEntity<ErrorResponse> handleFeatureNotAvailableException(FeatureNotAvailableException ex) {
        log.warn("🔒 Feature no disponible: {} - Plan actual: {}, Requerido: {}", 
            ex.getFeature(), ex.getPlanActual(), ex.getPlanRequerido());
        
        ErrorResponse error = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.PAYMENT_REQUIRED.value())  // 402 Payment Required
                .error("Feature Not Available")
                .message(ex.getMessage())
                .build();
        
        return ResponseEntity.status(HttpStatus.PAYMENT_REQUIRED).body(error);
    }

    /**
     * Maneja excepciones genéricas no capturadas.
     */
    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorResponse> handleGenericException(Exception ex) {
        log.error("❌ Error interno del servidor: {}", ex.getMessage(), ex);
        
        ErrorResponse error = ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.INTERNAL_SERVER_ERROR.value())
                .error("Internal Server Error")
                .message("Ha ocurrido un error interno. Por favor contacta al administrador.")
                .build();
        
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(error);
    }

    /**
     * DTO para respuestas de error estandarizadas.
     */
    @lombok.Data
    @lombok.Builder
    public static class ErrorResponse {
        private LocalDateTime timestamp;
        private int status;
        private String error;
        private String message;
        private Map<String, String> validationErrors;
    }
}
