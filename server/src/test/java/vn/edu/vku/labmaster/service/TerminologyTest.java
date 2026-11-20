package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.tcp.Json;

import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** v1.7 – "Môi trường sử dụng" (bộ từ hiển thị). */
class TerminologyTest {

    private static com.fasterxml.jackson.databind.JsonNode j(String s) throws Exception {
        return Json.parse(s.getBytes(StandardCharsets.UTF_8));
    }

    @AfterEach
    void reset() {
        Terms.setCurrent(Terms.GENERAL);
    }

    @Test
    void presets() throws Exception {
        assertThat(TerminologyService.validate(j("{\"preset\":\"education\"}"))).isEqualTo(Terms.EDUCATION);
        assertThat(TerminologyService.validate(j("{\"preset\":\"ENTERPRISE\",\"manager\":\"bị bỏ qua\"}"))).isEqualTo(Terms.ENTERPRISE);
        assertThat(Terms.GENERAL.manager()).isEqualTo("người quản lý");
        assertThat(Terms.EDUCATION.User()).isEqualTo("Sinh viên");
    }

    @Test
    void custom_validatedAndFirstLetterLowercased() throws Exception {
        Terms t = TerminologyService.validate(j(
                "{\"preset\":\"CUSTOM\",\"manager\":\"Kỹ thuật viên\",\"user\":\"học viên\",\"session\":\"Lớp học\",\"exam\":\"Bài sát hạch\",\"userCode\":\"mã HV\"}"));
        assertThat(t.manager()).isEqualTo("kỹ thuật viên");
        assertThat(t.userCode()).isEqualTo("mã HV");
        assertThat(t.Session()).isEqualTo("Lớp học");
    }

    @Test
    void custom_invalid() {
        assertThatThrownBy(() -> TerminologyService.validate(j("{\"preset\":\"CUSTOM\",\"manager\":\"a\"}"))).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> TerminologyService.validate(j("{\"preset\":\"CUSTOM\",\"manager\":\"" + "x".repeat(41)
                + "\",\"user\":\"u\",\"session\":\"s\",\"exam\":\"e\",\"userCode\":\"c\"}"))).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> TerminologyService.validate(j("{\"preset\":\"OTHER\"}"))).isInstanceOf(ApiException.class);
    }

    @Test
    void storedBroken_fallsBackToGeneral() throws Exception {
        assertThat(TerminologyService.parseStored(j("{\"preset\":\"CUSTOM\"}"))).isEqualTo(Terms.GENERAL);
    }

    @Test
    void currentUsedInMessages() {
        Terms.setCurrent(Terms.ENTERPRISE);
        assertThat(Terms.current().Session() + " đã kết thúc").isEqualTo("Ca làm việc đã kết thúc");
        assertThat(TerminologyService.agentPayload(Terms.current())).containsEntry("user", "nhân viên").containsEntry("preset", "ENTERPRISE");
    }
}
