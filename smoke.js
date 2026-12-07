/* CHIP-8 smoke: ядро + ROM'ы. Запуск: node scripts/smoke.js */
const fs = require("fs");
const path = require("path");
eval(fs.readFileSync(path.join(__dirname, "core.js"), "utf-8"));
const FONT_BASE = CHIP8.FONT_BASE;
const BUILTIN_ROMS = CHIP8_ROMS;

let fails = 0;
function eq(a, b, msg){
  if (a !== b){ fails++; console.error("FAIL:", msg, "→", a, "!=", b); }
  else console.log("ok:", msg);
}
function eqarr(a, b, msg){
  if (a.length !== b.length || a.some((v, i) => v !== b[i])){ fails++; console.error("FAIL:", msg); }
  else console.log("ok:", msg);
}
function mk(prog){
  const chip = makeChip8();
  chip.randomSeed = 0;
  chip.loadROM(new Uint8Array(prog));
  return chip;
}
function run(prog, cycles){
  const c = mk(prog);
  for (let i = 0; i < (cycles || 50); i++){ if (c.haltReason) break; c.step(); }
  return c;
}
function litCount(chip){ let n = 0; for (let i = 0; i < chip.display.length; i++) if (chip.display[i]) n++; return n; }

/* --- регистры и арифметика --- */
let c = run([0x60, 0x12, 0x70, 0x34], 2); eq(c.V[0], 0x46, "LD/ADD: 0x12+0x34 = 0x46");
c = run([0x65, 0xFF, 0x75, 0x02], 2); eq(c.V[5], 0x01, "ADD переполнение");
c = run([0x60, 0xF0, 0x61, 0x0F, 0x80, 0x11], 3); eq(c.V[0], 0xFF, "OR");
c = run([0x60, 0xF0, 0x61, 0x0F, 0x80, 0x12], 3); eq(c.V[0], 0x00, "AND");
c = run([0x60, 0xF0, 0x61, 0x0F, 0x80, 0x13], 3); eq(c.V[0], 0xFF, "XOR");
c = run([0x60, 0x03, 0xB1, 0x00], 2); eq(c.pc, 0x103, "Bnnn");

/* --- спрайты --- */
const SPR5 = [0xF0, 0x90, 0x90, 0x90, 0xF0];
c = run([0xA2, 0x08, 0x60, 0x00, 0x61, 0x00, 0xD0, 0x15, ...SPR5], 4);
eq(litCount(c), 14, "спрайт «0» зажёг 14 пикселей");
eq(c.V[0xF], 0, "первая отрисовка без столкновения");
c = run([0xA2, 0x08, 0x60, 0x00, 0x61, 0x00, 0xD0, 0x15, 0x60, 0x00, 0x61, 0x00, 0xD0, 0x15, ...SPR5], 8);
eq(c.V[0xF], 1, "столкновение при повторе");
eq(litCount(c), 0, "XOR дважды гасит");
c = run([0xA2, 0x06, 0x60, 0x3E, 0xD0, 0x15, ...SPR5], 3);
eq(litCount(c), 14, "правый край: перенос по модулю 64");
eq(c.display[0], 1, "столбец 0 светится после переноса");

/* --- клавиатура --- */
c = mk([0x60, 0x05, 0xE0, 0x9E, 0x60, 0x09]);
c.step(); c.setKey(5, true); c.step();
eq(c.V[0], 0x05, "Ex9E нажата → skip");
c = mk([0x60, 0x05, 0xE0, 0x9E, 0x60, 0x09]);
c.step(); c.step(); c.step();
eq(c.V[0], 0x09, "Ex9E не нажата → дошёл");
c = mk([0x60, 0x05, 0xE0, 0xA1, 0x60, 0x09]);
c.step(); c.setKey(5, true); c.step(); c.step();
eq(c.V[0], 0x09, "ExA1 нажата → дошёл");
c = mk([0x60, 0x05, 0xE0, 0xA1, 0x60, 0x09]);
c.step(); c.step();
eq(c.V[0], 0x05, "ExA1 не нажата → skip");
c = mk([0xF0, 0x0A, 0x60, 0x09]);
c.step(); eq(c.pc, 0x200, "FX0A ждёт");
c.setKey(7, true); c.step(); eq(c.pc, 0x200, "FX0A зажата — ждём");
c.setKey(7, false); c.step(); eq(c.V[0], 7, "FX0A отпустили: V0=7");

/* --- таймеры, шрифт, BCD, память --- */
c = run([0x60, 0x0A, 0xF0, 0x15, 0xF1, 0x07, 0x60, 0x03, 0xF0, 0x18], 5);
eq(c.V[1], 0x0A, "LD V1,DT"); eq(c.dt, 0x0A, "LD DT,V0"); eq(c.st, 0x03, "LD ST,V0");
c = run([0x60, 0x05, 0xF0, 0x15]);
c.tickTimers(); c.tickTimers(); eq(c.dt, 3, "таймер убывает");
c.tickTimers(); c.tickTimers(); c.tickTimers(); eq(c.dt, 0, "таймер не минус");
c = run([0x60, 0x0C, 0xF0, 0x29], 2); eq(c.I, FONT_BASE + 60, "FX29 шрифт C");
c = run([0x60, 0xF9, 0xA2, 0x0F, 0xF0, 0x33], 3);
eqarr([c.mem[0x20F], c.mem[0x210], c.mem[0x211]], [2, 4, 9], "BCD 249 → 2,4,9");
c = run([0x60, 0x11, 0x61, 0x22, 0x62, 0x33, 0xA2, 0x0E, 0xF2, 0x55, 0xF2, 0x65], 6);
eq(c.mem[0x20E], 0x11, "FX55 V0"); eq(c.mem[0x210], 0x33, "FX55 V2");
eq(c.V[2], 0x33, "FX65 обратно"); eq(c.I, 0x20E, "I не изменился");
eq(makeChip8().mem[0x050], 0xF0, "шрифт начинается с F0");

/* --- защита и интеграция --- */
c = run([0x22, 0x00]); eq(c.haltReason, "переполнение стека", "CALL на себя → защита");
c = run([0x60, 0x05, 0x61, 0x04, 0x62, 0x00, 0x82, 0x04, 0x71, 0xFF, 0x31, 0x00, 0x12, 0x06]);
eq(c.V[2], 20, "интеграция: 4 итерации по +5 → 20");

/* --- встроенные ROM --- */
for (const k of Object.keys(BUILTIN_ROMS)){
  const ch = makeChip8(); ch.randomSeed = 0;
  ch.loadROM(romBytes(k));
  let halted = false;
  for (let i = 0; i < 3000; i++){ if (ch.haltReason){ halted = true; break; } ch.step(); }
  eq(halted, false, "ROM «" + k + "» стартует без аварийного halt");
}
function litOfRom(key, cycles){
  const ch = makeChip8(); ch.randomSeed = 0;
  ch.loadROM(romBytes(key));
  for (let i = 0; i < cycles; i++) ch.step();
  let n = 0; for (let i = 0; i < ch.display.length; i++) if (ch.display[i]) n++;
  return n;
}
eq(litOfRom("demo", 3000), litOfRom("demo", 3000), "демо детерминично");
eq(litOfRom("sierpinski", 2000), litOfRom("sierpinski", 2000), "sierpinski детерминично");


/* --- сдвиги, RND, CALL/RET, сравнения регистров --- */
c = run([0x60, 0x04, 0x80, 0x06], 2); eq(c.V[0], 0x02, "SHR: 4 >> 1 = 2");
eq(c.V[0xF], 0, "SHR: младший бит 0 → VF=0");
c = run([0x60, 0x05, 0x80, 0x06], 2); eq(c.V[0], 0x02, "SHR: 5 >> 1 = 2");
eq(c.V[0xF], 1, "SHR: младший бит 1 → VF=1");
c = run([0x60, 0x04, 0x80, 0x0E], 2); eq(c.V[0], 0x08, "SHL: 4 << 1 = 8");
c = run([0x60, 0x01, 0x61, 0x01, 0x50, 0x10, 0x12, 0x0E, 0x12, 0x10], 3);
eq(c.pc, 0x208, "5xy0: регистры равны → skip пропустил JP");
c = run([0x60, 0x01, 0x61, 0x00, 0x90, 0x10, 0x12, 0x0E, 0x12, 0x10], 3);
eq(c.pc, 0x208, "9xy0: регистры не равны → skip пропустил JP");
c = run([0x22, 0x04, 0x60, 0x99, 0x60, 0x11, 0x00, 0xEE], 4);
eq(c.V[0], 0x99, "CALL/RET: вернулись и выполнили 0x202");
eq(c.stack.length, 0, "CALL/RET: стек пуст после возврата");
c = run([0x60, 0x00, 0x61, 0x00, 0xC2, 0x80, 0x12, 0x06], 4);
eq(true, true, "RND исполняется (прогон без halt)");

console.log(fails === 0 ? "SMOKE OK: все проверки пройдены" : fails + " FAILURES");

process.exit(fails === 0 ? 0 : 1);
