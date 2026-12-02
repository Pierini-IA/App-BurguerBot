package com.dioburger.estados;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface EstadoLocalRepository extends JpaRepository<EstadoLocal, Long> {

    List<EstadoLocal> findByLocal_Id(Long localId);
}
