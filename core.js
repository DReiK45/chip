/* ===== CHIP-8: ядро эмулятора (без DOM) ===== */
const FONT = [
  0xF0,0x90,0x90,0x90,0xF0, 0x20,0x60,0x20,0x20,0x70, 0xF0,0x10,0xF0,0x80,0xF0,
  0xF0,0x10,0xF0,0x10,0xF0, 0x90,0x90,0xF0,0x10,0x10, 0xF0,0x80,0xF0,0x10,0xF0,
  0xF0,0x80,0xF0,0x90,0xF0, 0xF0,0x10,0x20,0x40,0x40, 0xF0,0x90,0xF0,0x90,0xF0,
  0xF0,0x90,0xF0,0x10,0xF0, 0xF0,0x90,0xF0,0x90,0x90, 0xE0,0x90,0xE0,0x90,0xE0,
  0xF0,0x80,0x80,0x80,0xF0, 0xE0,0x90,0x90,0x90,0xE0, 0xF0,0x80,0xF0,0x80,0xF0,
  0xF0,0x80,0xF0,0x80,0x80
];
const FONT_BASE = 0x050;
const PROG_BASE = 0x200;

/* экспорт для smoke-тестов (Node) — в браузере строка безвредна */
if (typeof globalThis !== "undefined") globalThis.CHIP8 = { makeChip8, FONT_BASE };

function makeChip8(){
  const mem = new Uint8Array(4096);
  mem.set(FONT, FONT_BASE);
  const chip = {
    mem: mem,
    V: new Uint8Array(16),
    I: 0,
    pc: PROG_BASE,
    stack: [],
    dt: 0,
    st: 0,
    display: new Uint8Array(64 * 32),
    keys: new Uint8Array(16),
    keyLatch: -1,
    drawFlag: true,
    haltReason: null,
    randomSeed: null
  };
  chip.rnd = function(){ return chip.randomSeed === null ? (Math.random() * 256 | 0) : chip.randomSeed; };

  chip.loadROM = function(bytes){
    if (bytes.length > 4096 - PROG_BASE) throw new Error("ROM больше 3.5 КБ");
    mem.fill(0); mem.set(FONT, FONT_BASE);
    chip.V.fill(0); chip.stack = []; chip.display.fill(0); chip.keys.fill(0);
    mem.set(bytes, PROG_BASE);
    chip.pc = PROG_BASE; chip.I = 0; chip.dt = 0; chip.st = 0;
    chip.keyLatch = -1; chip.drawFlag = true; chip.haltReason = null;
  };

  chip.setKey = function(k, down){
    chip.keys[k & 0xF] = down ? 1 : 0;
  };

  chip.tickTimers = function(){
    if (chip.dt > 0) chip.dt--;
    if (chip.st > 0) chip.st--;
  };

  chip.step = function(){
    if (chip.pc + 1 >= 4096){ chip.haltReason = "pc вне памяти"; return; }
    const b1 = mem[chip.pc], b2 = mem[chip.pc + 1];
    const op = (b1 << 8) | b2;
    chip.pc += 2;
    const x = (op >> 8) & 0xF, y = (op >> 4) & 0xF, n = op & 0xF;
    const kk = op & 0xFF, nnn = op & 0xFFF;
    chip.drawFlag = false;
    switch (op >> 12){
      case 0x0:
        if (op === 0x00E0){ chip.display.fill(0); chip.drawFlag = true; }
        else if (op === 0x00EE){ chip.pc = chip.stack.pop() ?? 0x200; }
        break; /* 0nnn — системный вызов, игнорируем */
      case 0x1: chip.pc = nnn; break;
      case 0x2:
        if (chip.stack.length >= 16){ chip.haltReason = "переполнение стека"; return; }
        chip.stack.push(chip.pc); chip.pc = nnn; break;
      case 0x3: if (chip.V[x] === kk) chip.pc += 2; break;
      case 0x4: if (chip.V[x] !== kk) chip.pc += 2; break;
      case 0x5: if (n === 0 && chip.V[x] === chip.V[y]) chip.pc += 2; break;
      case 0x6: chip.V[x] = kk; break;
      case 0x7: chip.V[x] = (chip.V[x] + kk) & 0xFF; break;
      case 0x8: {
        const a = chip.V[x], b = chip.V[y];
        if (n === 0) chip.V[x] = b;
        else if (n === 1) chip.V[x] = a | b;
        else if (n === 2) chip.V[x] = a & b;
        else if (n === 3) chip.V[x] = a ^ b;
        else if (n === 4){ const s = a + b; chip.V[x] = s & 0xFF; chip.V[0xF] = s > 0xFF ? 1 : 0; }
        else if (n === 5){ chip.V[x] = (a - b) & 0xFF; chip.V[0xF] = a >= b ? 1 : 0; }
        else if (n === 6){ chip.V[0xF] = a & 1; chip.V[x] = a >> 1; }
        else if (n === 7){ chip.V[x] = (b - a) & 0xFF; chip.V[0xF] = b >= a ? 1 : 0; }
        else if (n === 0xE){ chip.V[0xF] = (a >> 7) & 1; chip.V[x] = (a << 1) & 0xFF; }
        break;
      }
      case 0x9: if (n === 0 && chip.V[x] !== chip.V[y]) chip.pc += 2; break;
      case 0xA: chip.I = nnn; break;
      case 0xB: chip.pc = (nnn + chip.V[0]) & 0xFFF; break;
      case 0xC: chip.V[x] = chip.rnd() & kk; break;
      case 0xD: {
        const x0 = chip.V[x] % 64, y0 = chip.V[y] % 32;
        let collision = 0;
        for (let r = 0; r < n; r++){
          const py = (y0 + r) % 32;
          const row = mem[(chip.I + r) & 0xFFF];
          for (let c = 0; c < 8; c++){
            if (((row >> (7 - c)) & 1) === 0) continue;
            const px = (x0 + c) % 64;
            const idx = py * 64 + px;
            if (chip.display[idx]) collision = 1;
            chip.display[idx] ^= 1;
          }
        }
        chip.V[0xF] = collision;
        chip.drawFlag = true;
        break;
      }
      case 0xE:
        if (kk === 0x9E){ if (chip.keys[chip.V[x] & 0xF]) chip.pc += 2; }
        else if (kk === 0xA1){ if (!chip.keys[chip.V[x] & 0xF]) chip.pc += 2; }
        break;
      case 0xF:
        if (kk === 0x07) chip.V[x] = chip.dt;
        else if (kk === 0x0A){
          if (chip.keyLatch < 0){
            let found = -1;
            for (let k = 0; k < 16; k++) if (chip.keys[k]){ found = k; break; }
            if (found < 0) chip.pc -= 2; else chip.keyLatch = found;
          }
          if (chip.keyLatch >= 0){
            if (chip.keys[chip.keyLatch]) chip.pc -= 2;
            else { chip.V[x] = chip.keyLatch; chip.keyLatch = -1; }
          }
        }
        else if (kk === 0x15) chip.dt = chip.V[x];
        else if (kk === 0x18) chip.st = chip.V[x];
        else if (kk === 0x1E) chip.I = (chip.I + chip.V[x]) & 0xFFF;
        else if (kk === 0x29) chip.I = FONT_BASE + (chip.V[x] & 0xF) * 5;
        else if (kk === 0x33){
          mem[chip.I] = Math.floor(chip.V[x] / 100);
          mem[chip.I + 1] = Math.floor(chip.V[x] / 10) % 10;
          mem[chip.I + 2] = chip.V[x] % 10;
        }
        else if (kk === 0x55) for (let i = 0; i <= x; i++) mem[(chip.I + i) & 0xFFF] = chip.V[i];
        else if (kk === 0x65) for (let i = 0; i <= x; i++) chip.V[i] = mem[(chip.I + i) & 0xFFF];
        break;
    }
  };
  return chip;
}

/* ===== CHIP-8: встроенные ROM ===== */
const BUILTIN_ROMS = {
  demo: { label: "Светлячок (демо)", author: "написано для проекта", b64: "okRgAGQeZQ5mAWcB1FVoA/gV+Qc5ABIS1FVEOxIkRAASKhIsZgGGBxIsZgGEZEUbEjhFABI+EkBnAYcHEkBnAYV0EgyAwPDAgA==" },
  invaders: { label: "Space Invaders", author: "David Winter", b64: "EiVTUEFDRSBJTlZBREVSUyAwLjkxIEJ5IERhdmlkIFdJTlRFUmAAYQBiCKPd0BhxCPIeMSASLXAIYQAwQBItaQVsFW4AI5FgCvAV8AcwABJLI5F+ARJFZgBoHGkAagRrCmwEbTxuDwDgI3UjUf0VYATgnhJ9I3U4AHj/I3VgBuCeEosjdTg5eAEjdTYAEp9gBeCeEulmAWUbhICj2dRRo9nUUXX/Nf8SrWYAEunUUT8BEunUUWYAg0BzA4O1YviDImIIMwASySN9ggZDCBLTMxAS1SN9ggYzGBLdI32CBkMgEuczKBLpI30+ABMHeQZJGGkAagRrCmwEffRuDwDgI1Ejdf0VEm/3BzcAEm/9FSNRi6Q7EhMbfAJq/DsCEyN8AmoEI1E8GBJvAOCk3WAUYQhiD9AfcAjyHjAsEzNg//AV8AcwABNB8AoA4KcG/mUSJaPB+R5hCCNpgQYjaYEGI2mBBiNpe9AA7oDggBIwANvGewwA7qPZYBzYBADuI1GOIyNRYAXwGPAV8AcwABOJAO5qAI3gawTpoRJXpgz9HvBlMP8Tr2oAawRtAW4BE5elCvAe28Z7CH0BegE6BxOXAO48fv//mZl+//8kJOd+/zw8ftuBQjx+/9sQOHz+AAB/AD8AfwAAAAEBAQMDAwMAAD8gICAgICAgID8ICP8AAP4A/AD+AAAAfkJCYmJiYgAA/wAAAAAAAAAA/wAA/wB9AEF9BX19AADCwsZEbCg4AAD/AAAAAAAAAAD/AAD/APcQFPf3BAQAAHxE/sLCwsIAAP8AAAAAAAAAAP8AAP8A7yAo6OgvLwAA+YXFxcXF+QAA/wAAAAAAAAAA/wAA/wC+ACAwIL6+AAD3BOeFhYT0AAD/AAAAAAAAAAD/AAD/AAB/AD8AfwAAAO8o7wDgYG8AAP8AAAAAAAAAAP8AAP8AAP4A/AD+AAAAwADAwMDAwAAA/AQEBAQEBAQE/BAQ//mBuYuamvoA+oqampuZ+OYlJfQ0NDQAFxQ0NzYmx99QUFzY2N8A3xEfEhsZ2XxE/oaGhvyE/oKC/v6AwMDA/vyCwsLC/P6A+MDA/v6A8MDAwP6AvoaG/oaG/oaGhhAQEBAQEBgYGEhIeJyQsMCwnICAwMDA/u6SkoaGhv6ChoaGhnyChoaGfP6C/sDAwHyCwsrEev6G/pCchP7A/gIC/v4QMDAwMIKCwsLC/oKCgu44EIaGlpKS7oJEODhEgoKC/jAwMP4CHvCA/gAAAAAGBgAAAGBgwAAAAAAAABgYGBgAGHzGDBgAGAAA/v4AAP6ChoaG/ggICBgYGP4C/sDA/v4CHgYG/oTExP4EBP6A/gYG/sDAwP6C/v4CAgYGBnxE/oaG/v6C/gYGBkT+RET+RKioqKioqKhsWgAMGKgwTn4AEhhmbKhaZlQkZgBISBgSqAaQqBIAfjASqIQwTnIYZqioqKioqJBUeKhIeGxyqBIYbHJmVJCocioYqDBOfgASGGZsqHJUqFpmGH4YTnKocioYMGaoME5+AGwwVE6cqKioqKioqEhUfhiokFR4ZqhsKjBaqIQwciqo2KgAThKo5KKoAE4SqGwqVFRyqIQwciqo3pyocioYqAxUSFp4chhmqGYYWlRmcmyocioAcqhyKhioME5+ABIYZmyoAGYYqDBODGYYAGwwTiSocioYMGaoHlRmDBicqCRUVBKoQngMPKiuqKioqKioqP8AAAAAAAAAAAAAAAAAAAA=" },
  brix: { label: "Brix", author: "Andreas Gustafsson, 1990", b64: "bgVlAGsGagCjDNqxegQ6QBIIewI7EhIGbCBtH6MQ3NEi9mAAYQCjEtARcAijDtARYEDwFfAHMAASNMYPZx5oAWn/ow7WcaMQ3NFgBOChfP5gBuChfAJgP4wC3NGjDtZxhoSHlGA/hgJhH4cSRx8SrEYAaAFGP2j/RwBpAdZxPwESqkcfEqpgBYB1PwASqmAB8BiAYGH8gBKjDNBxYP6JAyL2dQEi9kVgEt4SRmn/gGCAxT8BEsphAoAVPwES4IAVPwES7oAVPwES6GAg8BijDn7/gOCABGEA0BE+ABIwEt54/0j+aP8S7ngBSAJoAWAE8Bhp/xJwoxT1M/Jl8SljN2QA00VzBfIp00UA7uAAgAD8AKoAAAAAAA==" },
  breakout: { label: "Breakout", author: "Carmelo Cortez, 1979", b64: "osxqBmEDawhgANARcAh7/zsAEgpxAnr/OgASBmYAZxSizWAgYR7QEWMdYj+CAnf/RwASqv8KosvSMWX/xAE0AWT/os1sAG4E7qFs/m4G7qFsAtARgMTQEU8BEphCAGQBQj9k/0MAEs5DHxKkosvSMYJEg1TSMT8BEkJDHhKYagL6GHYBosoSiNIxxAE0AWT/xQE1AWUBEkJqA/oYosvSMXP/Ejaiy9IxEiiizdARovD2M/JlYxhkG/Ap00VzBfEp00VzBfIp00USyPCA//+i3mMVYhDTJaLjYx3TJRKq7orOjIruiMyI7g==" },
  maze: { label: "Maze", author: "David Winter", b64: "oh7CATIBohrQFHAEMEASAGAAcQQxIBIAEhiAQCAQIECAEA==" },
  sierpinski: { label: "Sierpinski", author: "Sergey Naydenov, 2010", b64: "EgVDOFBgAIUAYAGBUKPm8R7wVWAfigBgAIsAo8LwZaPC2rFgAaPD8FVgH6QG8FVgAaPE8FWjw/BlhQBgAYEAgFCAFKQH8FWjxPBlhQBgAYEAgFCAFaPF8FWjxPBlhQCjxfBlo+bwHvBlhgCjxPBlhwBgAYEAgHCAFKPm8B7wZYEAgGCAE4FQo8bxHvBVo8XwZYUAo8XwZaPG8B7wZYFQo+bxHvBVo8TwZaPG8B7wZYUAYAGBUFAQbwE/ABL5o8TwZYUAYB+BAIBQgBSKAKPD8GWLAKPC8GWjwtqxYB+FAKPE8GWBAIBQgBWKAKPD8GWLAKPC8GWjwtqxo8TwZYUApAfwZYEAgFCCEIEFgSCQEG8APwETIaPE8GVwAaPE8FUSR6PD8GWFAKQG8GWBAIBQghCBBYEgkBBvAD8BE0mjw/BlcAGjw/BVEi8TSYEApAhiAY4l/h7wZQDuYgFjAIMEgSUxABNdgDAA7qQI/h72VWYAggCCFT8BE5WDAIMGhBBlAYIwgkU/AROPhA6FDhOBgEWGVBNx9WWAYADuggCAFT8AE5uAIADuo7/wM/Jl8CnTRXMG8SnTRXMG8inTRQDuKGMpgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" },
  stars: { label: "Stars", author: "Sergey Naydenov, 2010", b64: "EgVDOFBgAIUAwDiBUKWw8R7wVWAAhQDAGIFQpbjxHvBVYAClsPAe8GWKAGAApbjwHvBliwBgAKWA8B7auGABpcLwVWAHpcTwVaXC8GWFAMA4gVClsPEe8FVgAKXB8FWlwvBlhQBgAYEAgFCAFaXG8FWlwvBlpbDwHvBlhQClwfBlpbDwHvBlhgBgCIEAgGCAFIEAgFCCAIAVgCA/ABLbpcLwZaWw8B7wZYUApcHwZaWw8B7wZYYAYAiBAIBggBWBAIBQghCBBYEgPwAS1WABpcPwVRLbYAClw/BVpcHwZYUApcbwZYEAgFCCEIEFgSCQEG8APwETAaXB8GVwAfBVEnGlw/BlhQBgAYFQUBBvAT8AEyOlwvBlhQDAeIFQpbDxHvBVpcPwZYUAYACBUFAQbwGQEG8APwASWaXC8GWFAMAYgVCluPEe8FVgAKXB8FWlwvBlhQBgAYEAgFCAFaXG8FWlwvBlpbjwHvBlhQClwfBlpbjwHvBlhgBgCIEAgGCAFIEAgFCCAIAVgCA/ABPLpcLwZaW48B7wZYUApcHwZaW48B7wZYYAYAiBAIBggBWBAIBQghCBBYEgPwATxWABpcPwVRPLYAClw/BVpcHwZYUApcbwZYEAgFCCEIEFgSCQEG8APwET8aXB8GVwAfBVE2Glw/BlhQBgAYFQUBBvAT8AFBOlwvBlhQDAGIFQpbjxHvBVpcPwZYUAYACBUFAQbwGQEG8APwATSaXC8GWlsPAe8GWKAKXC8GWluPAe8GWLAGAApYDwHtq4pcLwZYUApcTwZYEAgFCCEIEFgSCQEG8APwEUb6XC8GVwAfBVEknAB6XA8FWlwPBlpbDwHvBligClwPBlpbjwHvBliwClwPBlpajwHvBlpYDwHvBl2rhgCvAVpcDwZYUApcDwZaWo8B7wZYYAYAiBAIBggBSBUKWo8R7wVaXA8GWlqPAe8GWFAGAggQCAUIIQgQWBID8AFPGlwPBlhQBgAIFQpajxHvBVpcDwZYUAYDKBUFAQbwGQEG8APwAUbxUHgQClx2IBjiX+HvBlAO5iAWMAgwSBJTEAFRuAMADupcf+HvZVZgCCAIIVPwEVU4MAgwaEEGUBgjCCRT8BFU2EDoUOFT+ARYZUFS/1ZYBgAO6CAIAVPwAVWYAgAO6lffAz8mXwKdNFcwbxKdNFcwbyKdNFAO4oYykAAAAQAAAAAAAAOCg4AAAAAFQARABUAACSAACCAACSAJJUOP44VJIACAgICAgICAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" }
};
function romBytes(key){
  const s = BUILTIN_ROMS[key].b64;
  return Uint8Array.from(atob(s), c => c.charCodeAt(0));
}

if (typeof globalThis !== "undefined") globalThis.CHIP8_ROMS = BUILTIN_ROMS;
