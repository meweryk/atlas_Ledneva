package io.github.meweryk.atlas;

import java.util.ArrayList;
import java.util.List;

/**
 * Команды ячейкам памяти прибора Фолля. Порядок команд тот же, что в Pribor_Foll.exe и AlfaMain (NMDrv.dll).
 * Команды «стереть всю память» (0x40) здесь нет намеренно.
 */
public final class VollCells {
    /** Обмен с прибором: read — отчёт № 1 (12 байт), write — отчёт № 2. */
    public interface Link {
        byte[] read();
        boolean write(byte[] report);
        void pause(int ms) throws InterruptedException;
    }

    public static final int LEN = 12, COUNT = 256, MAX_SUM = 20;
    private static final int SET_ADDRESS = 0x00, RESET_FILE = 0x13, TRANS_NAT = 0x32, FILE_RAM = 0x33, ERASE = 0x41,
            CHECK = 0x43, TO_FILE = 0x54, EXT_TO_MEMORY = 0x56;

    private final Link link;

    public VollCells(Link link) { this.link = link; }

    private void send(int cmd, int n) throws Exception {
        byte[] o = new byte[LEN];
        o[0] = 2; o[1] = (byte) cmd; o[2] = (byte) n; o[3] = (byte) (n >> 8);
        if (!link.write(o)) throw new Exception("прибор не принял команду");
    }
    private byte[] frame() throws Exception {
        byte[] b = link.read();
        if (b == null) throw new Exception("прибор не ответил");
        return b;
    }
    private boolean busy(int n) throws Exception { send(SET_ADDRESS, n); send(CHECK, 0); return (frame()[4] & 2) != 0; }
    public void reset() throws Exception { send(RESET_FILE, 0); }
    private void connect(int[] n) throws Exception { reset(); for (int x : n) { send(SET_ADDRESS, x); send(TO_FILE, 0); } }

    /** Номера ячеек «1,2,3»; null — если среди них есть неверный. */
    public static int[] parse(String s) {
        if (s == null || s.isEmpty()) return new int[0];
        String[] p = s.split(",", -1);
        if (p.length > COUNT) return null;
        int[] n = new int[p.length];
        for (int i = 0; i < p.length; i++) {
            if (!p[i].matches("\\d{1,3}")) return null;
            n[i] = Integer.parseInt(p[i]);
            if (n[i] >= COUNT) return null;
        }
        return n;
    }

    /** Ответ для страницы (JSON). Вызывать, пока никто другой не обращается к прибору. */
    public String run(String op, int[] n) throws Exception {
        if (n == null) return bad("неверный номер ячейки");
        if (op == null) return bad("неизвестная команда");
        switch (op) {
            case "clear": reset(); return ok("");
            case "connect":
                if (n.length > MAX_SUM) return bad("в сумматор помещается не больше " + MAX_SUM);
                connect(n); return ok("");
            case "transfer":
                if (n.length == 0) return bad("сумматор пуст");
                if (n.length > MAX_SUM) return bad("в сумматор помещается не больше " + MAX_SUM);
                connect(n); send(TRANS_NAT, 0); link.pause(3000); return ok("");
            case "scan": {
                StringBuilder m = new StringBuilder();
                for (int i = 0; i < COUNT; i++) m.append(busy(i) ? '1' : '0');
                reset(); return ok(",\"map\":\"" + m + "\"");
            }
            case "probe": return ok(",\"steps\":[" + probe() + "]");
            case "check": case "record": case "erase": break;
            default: return bad("неизвестная команда");
        }
        if (n.length != 1) return bad("нужна одна ячейка");
        int c = n[0];
        if (op.equals("check")) { boolean b = busy(c); reset(); return ok(",\"busy\":" + b); }
        if (op.equals("record")) {
            reset();
            if (busy(c)) { reset(); return bad("ячейка " + c + " занята, запись не сделана"); }
            send(FILE_RAM, 0); send(SET_ADDRESS, c); send(EXT_TO_MEMORY, 0);
            boolean err = (frame()[4] & 0x40) != 0; link.pause(3000);
            boolean now = busy(c); reset();
            if (err) return bad("прибор сообщил об ошибке записи");
            return now ? ok("") : bad("после записи ячейка " + c + " осталась свободной");
        }
        if (!busy(c)) { reset(); return bad("ячейка " + c + " уже свободна"); }
        send(SET_ADDRESS, c); send(ERASE, 0); link.pause(1000);
        boolean left = busy(c); reset();
        return left ? bad("ячейка " + c + " не стёрлась") : ok("");
    }

    // Проверка связи: что отвечает прибор до и после каждой команды. Память не меняется.
    private String frames() throws Exception {
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < 4; i++) {
            if (i > 0) { s.append(' '); link.pause(60); }
            for (byte b : frame()) s.append(String.format("%02X", b & 255));
        }
        return s.toString();
    }
    private String probe() throws Exception {
        List<String> r = new ArrayList<>();
        reset(); r.add("reset|" + frames());
        send(SET_ADDRESS, 3); r.add("address3|" + frames());
        send(TO_FILE, 0); r.add("connect3|" + frames());
        send(SET_ADDRESS, 4); send(TO_FILE, 0); r.add("connect3+4|" + frames());
        reset(); r.add("reset|" + frames());
        send(SET_ADDRESS, 241); send(TO_FILE, 0); r.add("connect241|" + frames());
        reset(); send(SET_ADDRESS, 3); send(CHECK, 0); r.add("check3|" + frames());
        send(SET_ADDRESS, 241); send(CHECK, 0); r.add("check241|" + frames());
        reset(); r.add("reset|" + frames());
        return "\"" + String.join("\",\"", r) + "\"";
    }

    private static String ok(String more) { return "{\"ok\":true" + more + "}"; }
    public static String bad(String e) { return "{\"ok\":false,\"error\":\"" + String.valueOf(e).replace('\\', ' ').replace('"', '\'').replaceAll("\\p{Cntrl}", " ") + "\"}"; }
}
