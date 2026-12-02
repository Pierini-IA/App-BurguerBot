package com.dioburger.ai;

import com.dioburger.security.CustomUserDetailsService;
import com.dioburger.security.JwtTokenProvider;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import static org.hamcrest.Matchers.containsString;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Tope diario del simulador del bot por local (ADR-015). Contexto propio con un tope de 2 (en
 * el resto de la suite es alto): el contador vive en memoria mientras dure el contexto, por eso
 * hay un solo test.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@TestPropertySource(properties = "app.bot.simulacion.max-por-dia=2")
class SimulacionTopeDiarioTest {

    static final String URL_SIM = "/api/local/mi-local/bot/simulacion";
    static final String UN_MENSAJE = "{\"mensajes\":[{\"rol\":\"CLIENTE\",\"texto\":\"hola\"}]}";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;

    @MockBean OpenAiClient openAiClient;

    private MockHttpServletRequestBuilder simular(String username, String body) {
        String token = jwt.generateToken(userDetailsService.loadUserByUsername(username));
        return post(URL_SIM).header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(body);
    }

    @Test
    @DisplayName("Tope 2 por día: la tercera simulación del local → 429 sin llamar a OpenAI; otro local tiene su propio contador; un 400 no cuenta")
    void topeDiario429() throws Exception {
        when(openAiClient.chatCompletion(any(), any(), any()))
                .thenReturn(new ChatCompletionResult("¡Hola!", null, "stop"));

        mvc.perform(simular("admin_palermo", UN_MENSAJE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.pruebasHoy").value(1))
                .andExpect(jsonPath("$.limiteDiario").value(2));
        mvc.perform(simular("admin_palermo", UN_MENSAJE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.pruebasHoy").value(2));
        mvc.perform(simular("admin_palermo", UN_MENSAJE))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.status").value(429))
                .andExpect(jsonPath("$.message").value(containsString("límite diario")));
        verify(openAiClient, times(2)).chatCompletion(any(), any(), any());

        // Recoleta: un request inválido (400) no consume pruebas; después tiene sus dos.
        mvc.perform(simular("admin_recoleta", "{\"mensajes\":[{\"rol\":\"BOT\",\"texto\":\"hola\"}]}"))
                .andExpect(status().isBadRequest());
        mvc.perform(simular("admin_recoleta", UN_MENSAJE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.pruebasHoy").value(1));
        mvc.perform(simular("admin_recoleta", UN_MENSAJE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.pruebasHoy").value(2));
        verify(openAiClient, times(4)).chatCompletion(any(), any(), any());
    }
}
