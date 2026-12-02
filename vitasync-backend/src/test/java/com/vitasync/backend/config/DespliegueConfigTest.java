package com.vitasync.backend.config;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** Despliegue en un hosting público: de dónde salen las credenciales de Firebase y qué sitios pueden llamar a la API (CORS). */
class DespliegueConfigTest {

    private static final byte[] DEL_CLASSPATH = "classpath".getBytes(StandardCharsets.UTF_8);

    // ---- credenciales ----

    @Test
    void laVariableConElJsonTienePrioridad() {
        var r = FirebaseConfig.leerCredenciales("{\"a\":1}", "/no/existe", () -> DEL_CLASSPATH);
        assertThat(new String(r.orElseThrow(), StandardCharsets.UTF_8)).isEqualTo("{\"a\":1}");
    }

    @Test
    void sinVariable_seLeeElArchivoIndicado(@TempDir Path tmp) throws Exception {
        Path f = tmp.resolve("serviceAccountKey.json");
        Files.writeString(f, "{\"b\":2}");
        var r = FirebaseConfig.leerCredenciales("  ", f.toString(), () -> DEL_CLASSPATH);
        assertThat(new String(r.orElseThrow(), StandardCharsets.UTF_8)).isEqualTo("{\"b\":2}");
    }

    @Test
    void sinNadaConfigurado_seUsaElClasspath_comoEnDesarrollo() {
        assertThat(FirebaseConfig.leerCredenciales("", "", () -> DEL_CLASSPATH).orElseThrow()).isEqualTo(DEL_CLASSPATH);
        assertThat(FirebaseConfig.leerCredenciales(null, null, () -> DEL_CLASSPATH)).isPresent();
    }

    @Test
    void unArchivoIndicadoQueNoExiste_noCaeSilenciosamenteAOtraLlave() {
        // Si se pidió explícitamente un archivo y no está, el servidor arranca SIN Firebase (503) en vez de usar otra llave sin avisar.
        assertThat(FirebaseConfig.leerCredenciales("", "/ruta/que/no/existe.json", () -> DEL_CLASSPATH)).isEmpty();
    }

    @Test
    void sinNingunaFuente_esVacio() {
        assertThat(FirebaseConfig.leerCredenciales("", "", () -> null)).isEmpty();
        assertThat(FirebaseConfig.leerCredenciales("", "", null)).isEmpty();
    }

    // ---- CORS ----

    @Test
    void parsearExtra_limpiaEspacios_ignoraVaciosYElComodinTotal() {
        assertThat(CorsConfig.parsearExtra(" https://a.web.app , ,https://b.com,* ")).containsExactly("https://a.web.app", "https://b.com");
        assertThat(CorsConfig.parsearExtra(null)).isEmpty();
        assertThat(CorsConfig.parsearExtra("   ")).isEmpty();
    }

    private static String permite(List<String> extra, String origen) throws Exception {
        var req = new MockHttpServletRequest("GET", "/api/firmware/ultima");
        req.addHeader("Origin", origen);
        req.addHeader("Host", "api.ejemplo.com");
        var res = new MockHttpServletResponse();
        FilterChain cadena = (a, b) -> { };
        CorsConfig.nuevoFiltro(extra).doFilter(req, res, cadena);
        return res.getHeader("Access-Control-Allow-Origin");
    }

    @Test
    void elSitioPublicado_soloPuedeLlamarSiSeConfiguro() throws Exception {
        assertThat(permite(List.of(), "https://vitasync-257d9.web.app")).as("sin configurar no se permite").isNull();
        assertThat(permite(List.of("https://vitasync-257d9.web.app"), "https://vitasync-257d9.web.app")).isEqualTo("https://vitasync-257d9.web.app");
    }

    @Test
    void unSitioAjenoSigueBloqueado_auncomoHayOrigenesConfigurados() throws Exception {
        assertThat(permite(List.of("https://vitasync-257d9.web.app"), "https://sitio-malicioso.com")).isNull();
        assertThat(permite(List.of("https://vitasync-257d9.web.app"), "https://vitasync-257d9.web.app.malicioso.com")).isNull();
    }

    @Test
    void sigueFuncionandoLoLocal() throws Exception {
        assertThat(permite(List.of(), "http://localhost:4200")).isEqualTo("http://localhost:4200");
        assertThat(permite(List.of(), "http://192.168.100.73:4200")).isEqualTo("http://192.168.100.73:4200");
    }

    /** Regresión: en Render las variables se llaman CORS_ORIGENES y FIREBASE_CREDENTIALS_*; application.yml debe enlazarlas a las propiedades que lee el código. */
    @Test
    void elYamlEnlazaLasVariablesDeEntornoDelDespliegue() throws Exception {
        String yml = Files.readString(Path.of("src/main/resources/application.yml"), StandardCharsets.UTF_8);
        assertThat(yml).contains("origenes-extra: ${CORS_ORIGENES:}");
        assertThat(yml).contains("credenciales-ruta: ${FIREBASE_CREDENTIALS_PATH:}");
        assertThat(yml).contains("credenciales-json: ${FIREBASE_CREDENTIALS_JSON:}");
    }
}
