package com.dioburger.model.enums;

/**
 * Enum que representa las modalidades de entrega de un pedido.
 * Define cómo el cliente recibirá su orden.
 * 
 * @author Dio Burger Team
 * @version 1.0.0
 */
public enum Modalidad {
    /**
     * Entrega a domicilio.
     */
    DELIVERY,
    
    /**
     * Retiro en el local.
     */
    RETIRAR,

    /**
     * Consumo en el salón: comanda de una mesa cargada por el mozo (ADR-019). Sigue el mismo
     * flujo de estados que RETIRAR (sin EN_CAMINO), no paga envío y el bot no la ofrece.
     */
    SALON
}
