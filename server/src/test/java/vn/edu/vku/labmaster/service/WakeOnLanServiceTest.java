package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Wake-on-LAN (v1.3): byte của magic packet + tính địa chỉ broadcast của subnet. */
class WakeOnLanServiceTest {

    @Test
    void magicPacket_is6xFF_then16xMac() {
        byte[] p = WakeOnLanService.magicPacket("00:1A:2B:3C:4D:5E");
        assertThat(p).hasSize(102);
        for (int i = 0; i < 6; i++) assertThat(p[i]).isEqualTo((byte) 0xFF);
        byte[] mac = {0x00, 0x1A, 0x2B, 0x3C, 0x4D, 0x5E};
        for (int r = 0; r < 16; r++) {
            for (int i = 0; i < 6; i++) assertThat(p[6 + r * 6 + i]).isEqualTo(mac[i]);
        }
    }

    @Test
    void magicPacket_acceptsDashAndLowercase() {
        assertThat(WakeOnLanService.magicPacket("aa-bb-cc-dd-ee-ff"))
                .isEqualTo(WakeOnLanService.magicPacket("AA:BB:CC:DD:EE:FF"));
    }

    @Test
    void magicPacket_rejectsInvalidMac() {
        assertThatThrownBy(() -> WakeOnLanService.magicPacket("00:1A:2B:3C:4D")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> WakeOnLanService.magicPacket("GG:1A:2B:3C:4D:5E")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> WakeOnLanService.magicPacket(null)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void directedBroadcast() {
        assertThat(WakeOnLanService.directedBroadcast("192.168.1.0/24")).isEqualTo("192.168.1.255");
        assertThat(WakeOnLanService.directedBroadcast("10.10.0.0/16")).isEqualTo("10.10.255.255");
        assertThat(WakeOnLanService.directedBroadcast("172.16.4.0/22")).isEqualTo("172.16.7.255");
        assertThat(WakeOnLanService.directedBroadcast("192.168.1.77/24")).isEqualTo("192.168.1.255"); // host bit bất kỳ
        assertThat(WakeOnLanService.directedBroadcast("192.168.1.128/25")).isEqualTo("192.168.1.255");
        assertThat(WakeOnLanService.directedBroadcast("192.168.1.0/30")).isEqualTo("192.168.1.3");
        assertThat(WakeOnLanService.directedBroadcast(" 10.0.0.0/8 ")).isEqualTo("10.255.255.255");
    }

    @Test
    void directedBroadcast_invalid_returnsNull() {
        assertThat(WakeOnLanService.directedBroadcast(null)).isNull();
        assertThat(WakeOnLanService.directedBroadcast("")).isNull();
        assertThat(WakeOnLanService.directedBroadcast("192.168.1.0")).isNull();
        assertThat(WakeOnLanService.directedBroadcast("192.168.1.0/33")).isNull();
        assertThat(WakeOnLanService.directedBroadcast("192.168.1.0/32")).isNull();
        assertThat(WakeOnLanService.directedBroadcast("192.168.1.0/0")).isNull();
        assertThat(WakeOnLanService.directedBroadcast("300.168.1.0/24")).isNull();
        assertThat(WakeOnLanService.directedBroadcast("fe80::/64")).isNull();
    }

    @Test
    void destinations_limitedAndDirectedBroadcast_ports9and7() {
        List<InetSocketAddress> d = WakeOnLanService.destinations("192.168.1.0/24");
        assertThat(d).extracting(a -> a.getHostString() + ":" + a.getPort())
                .containsExactly("255.255.255.255:9", "255.255.255.255:7", "192.168.1.255:9", "192.168.1.255:7");
        assertThat(WakeOnLanService.destinations(null)).extracting(a -> a.getHostString() + ":" + a.getPort())
                .containsExactly("255.255.255.255:9", "255.255.255.255:7");
    }

    @Test
    void magicPacket_acceptsMacWithoutSeparators_rejectsMixed() {
        assertThat(WakeOnLanService.magicPacket("001a2b3c4d5e")).isEqualTo(WakeOnLanService.magicPacket("00:1A:2B:3C:4D:5E"));
        assertThatThrownBy(() -> WakeOnLanService.magicPacket("00:1A-2B:3C:4D:5E")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> WakeOnLanService.magicPacket("001a2b3c4d5e6f")).isInstanceOf(IllegalArgumentException.class);
    }

    /** Windows gửi 255.255.255.255 ra 1 card duy nhất → thêm broadcast của từng card, không trùng lặp. */
    @Test
    void destinations_includeNicBroadcasts_deduplicated() {
        List<InetSocketAddress> d = WakeOnLanService.destinations("192.168.1.0/24", List.of("192.168.1.255", "10.0.0.255"));
        assertThat(d).extracting(a -> a.getHostString() + ":" + a.getPort())
                .containsExactly("255.255.255.255:9", "255.255.255.255:7", "192.168.1.255:9", "192.168.1.255:7",
                        "10.0.0.255:9", "10.0.0.255:7");
    }

    @Test
    void localBroadcasts_areIpv4_andCached() {
        WakeOnLanService w = new WakeOnLanService();
        List<String> first = w.localBroadcasts();
        assertThat(first).allMatch(h -> h.matches("^\\d{1,3}(\\.\\d{1,3}){3}$"));
        assertThat(w.localBroadcasts()).isSameAs(first); // cache 60s, không liệt kê card lại mỗi máy
    }

    @Test
    void wake_invalidMac_returnsFalse_withoutThrowing() {
        assertThat(new WakeOnLanService().wake("not-a-mac", "192.168.1.0/24")).isFalse();
    }
}
