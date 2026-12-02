package com.dioburger.security;

import com.dioburger.model.enums.Rol;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

import java.util.Collection;
import java.util.List;

/**
 * Usuario autenticado con el dato que hace falta para el aislamiento multi-tenant:
 * el local al que pertenece. Un SUPERADMIN no tiene local ({@code localId == null}).
 */
public record UsuarioPrincipal(
        Long id,
        String username,
        String password,
        Rol rol,
        Long localId
) implements UserDetails {

    public boolean esSuperadmin() {
        return rol == Rol.ROLE_SUPERADMIN;
    }

    @Override
    public Collection<? extends GrantedAuthority> getAuthorities() {
        return List.of(new SimpleGrantedAuthority(rol.name()));
    }

    @Override
    public String getPassword() {
        return password;
    }

    @Override
    public String getUsername() {
        return username;
    }

    @Override
    public boolean isAccountNonExpired() {
        return true;
    }

    @Override
    public boolean isAccountNonLocked() {
        return true;
    }

    @Override
    public boolean isCredentialsNonExpired() {
        return true;
    }

    @Override
    public boolean isEnabled() {
        return true;
    }

    /** Nunca exponer el hash en logs. */
    @Override
    public String toString() {
        return "UsuarioPrincipal[id=" + id + ", username=" + username + ", rol=" + rol + ", localId=" + localId + "]";
    }
}
