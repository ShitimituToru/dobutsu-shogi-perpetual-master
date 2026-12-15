import {AI} from "./ai";
import "./bootstrap";
import {UI, Engine} from "./ui";
import {WhiteAI} from "./ai_white";
import $ from "jquery";
// Fonts are bundled so the app (and the Android build) works offline.
import "@fontsource/shippori-mincho/600.css";
import "@fontsource/zen-maru-gothic/500.css";
import "@fontsource/zen-maru-gothic/700.css";
//@ts-ignore
import white_txt from "./ai_white.txt?raw";

// The data base is stored as 8-bit grayscale PNG files (lossless).
// Decode a PNG by hand: concatenate IDAT, inflate, and undo the row filters.
async function inflate(data: Uint8Array): Promise<Uint8Array> {
    const stream = new Blob([data]).stream().pipeThrough(new (window as any).DecompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function decode_png(buf: Uint8Array): Promise<Uint8Array> {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    let pos = 8, width = 0, height = 0;
    const idat: Uint8Array[] = [];
    while (pos < buf.length) {
        const len = dv.getUint32(pos);
        const type = String.fromCharCode(buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]);
        const body = buf.subarray(pos + 8, pos + 8 + len);
        if (type === "IHDR") {
            width = dv.getUint32(pos + 8);
            height = dv.getUint32(pos + 12);
            if (body[8] !== 8 || body[9] !== 0 || body[12] !== 0) throw new Error("unexpected PNG format");
        }
        else if (type === "IDAT") idat.push(body);
        else if (type === "IEND") break;
        pos += 12 + len;
    }
    let total = 0;
    for (const c of idat) total += c.length;
    const z = new Uint8Array(total);
    let o = 0;
    for (const c of idat) { z.set(c, o); o += c.length; }
    const raw = await inflate(z);
    const out = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
        const f = raw[y * (width + 1)];
        const src = y * (width + 1) + 1;
        const dst = y * width;
        for (let x = 0; x < width; x++) {
            const a = x > 0 ? out[dst + x - 1] : 0;
            const b = y > 0 ? out[dst - width + x] : 0;
            const c = x > 0 && y > 0 ? out[dst - width + x - 1] : 0;
            let v = raw[src + x];
            if (f === 1) v += a;
            else if (f === 2) v += b;
            else if (f === 3) v += (a + b) >> 1;
            else if (f === 4) {
                const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
                v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
            }
            out[dst + x] = v & 255;
        }
    }
    return out;
}

let loaded = 0, total_bytes = 0;

async function fetch_bytes(url: string, msg: HTMLElement): Promise<Uint8Array> {
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error("failed to load " + url);
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let n = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        n += value.length;
        loaded += value.length;
        msg.textContent = "データ読み込み中 " + Math.min(100, Math.floor(loaded / total_bytes * 100)) + "%";
    }
    const buf = new Uint8Array(n);
    let o = 0;
    for (const c of chunks) { buf.set(c, o); o += c.length; }
    return buf;
}

async function load_plane(base: string, plane: any, msg: HTMLElement): Promise<Uint8Array> {
    const parts = await Promise.all(plane.files.map(async (f: string) => decode_png(await fetch_bytes(base + f, msg))));
    const out = new Uint8Array(plane.length);
    let o = 0;
    for (const p of parts) {
        const n = Math.min(p.length, plane.length - o);
        out.set(p.subarray(0, n), o);
        o += n;
    }
    let sum = 0;
    for (let i = 0; i < out.length; i++) sum = (sum + out[i]) % 4294967296;
    if (o !== plane.length || sum !== plane.sum) throw new Error("data is broken");
    return out;
}

// the gote data base is large: load it once, only when needed
let black_ai: Promise<AI> | null = null;
function load_black_ai(msg: HTMLElement): Promise<AI> {
    if (!black_ai) {
        black_ai = (async () => {
            const base = import.meta.env.BASE_URL + "data/";
            const meta = await (await fetch(base + "meta.json")).json();
            total_bytes = meta.total_bytes;
            const [assign, cls, idx] = await Promise.all([
                load_plane(base, meta.planes.assign, msg),
                load_plane(base, meta.planes.cls, msg),
                load_plane(base, meta.planes.idx, msg),
            ]);
            return new AI({ primes: meta.primes, assign, cls, idx });
        })();
        black_ai.catch(() => { black_ai = null; loaded = 0; });
    }
    return black_ai;
}

let white_ai: WhiteAI | null = null;
let initial_html = "";
let starting = false;
let flipped = false;

async function start(gote: boolean) {
    if (starting) return;
    const cur = (window as any).ui;
    if (cur && cur.locked) return; // wait until the current move finishes
    starting = true;
    try {
        $("#board-box").stop(true, true);
        $("#container").html(initial_html);
        const msg = document.getElementById("msg")!;
        let ai: Engine;
        if (gote) {
            msg.textContent = "データ読み込み中";
            ai = await load_black_ai(msg);
        }
        else {
            if (!white_ai) white_ai = new WhiteAI(white_txt);
            ai = white_ai;
        }
        const ui = new UI(ai, gote);
        (window as any).ui = ui;
        if (flipped) ui.flip(true); // right after start, before the master's first move animates
        $("#flip").click(() => { if (ui.flip()) flipped = ui.flipped; });
        $("#play-sente").click(() => { history.replaceState(null, "", "#sente"); start(false); });
        $("#play-gote").click(() => { history.replaceState(null, "", "#gote"); start(true); });
        $("#reset").click(() => start(gote));
    }
    catch (e) {
        document.getElementById("msg")!.textContent = "読み込みに失敗しました: " + e;
        $("#play-sente").click(() => start(false));
        $("#play-gote").click(() => start(true));
        $("#reset").click(() => start(gote));
    }
    finally {
        starting = false;
    }
}

initial_html = $("#container").html();
start(location.hash !== "#sente");
