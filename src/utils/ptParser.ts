import { inflateSync } from 'fflate';
import type { PtClassEntry, PtModelInfo } from '../types/pos';

/**
 * Extracts `data.pkl` directly from a PyTorch `.pt` ZIP file using File.slice()
 * so multi-hundred-MB weight tensors are never loaded into browser memory.
 */
async function extractPklBytesFromPtFile(file: File): Promise<Uint8Array> {
  const tailSize = Math.min(file.size, 131072); // 128 KB tail covers EOCD + comment
  const tailBuf = new Uint8Array(await file.slice(file.size - tailSize, file.size).arrayBuffer());

  // Locate ZIP End of Central Directory signature (0x06054b50)
  let eocdOffset = -1;
  for (let i = tailBuf.length - 22; i >= 0; i--) {
    if (
      tailBuf[i] === 0x50 &&
      tailBuf[i + 1] === 0x4b &&
      tailBuf[i + 2] === 0x05 &&
      tailBuf[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new Error('File tidak berformat arsip ZIP PyTorch (.pt) yang valid.');
  }

  const tailView = new DataView(tailBuf.buffer, tailBuf.byteOffset, tailBuf.byteLength);
  let cdSize = tailView.getUint32(eocdOffset + 12, true);
  let cdOffset = tailView.getUint32(eocdOffset + 16, true);

  // Handle Zip64 EOCD locator if present
  if (cdOffset === 0xffffffff || cdSize === 0xffffffff) {
    const zip64LocOffset = eocdOffset - 20;
    if (
      zip64LocOffset >= 0 &&
      tailBuf[zip64LocOffset] === 0x50 &&
      tailBuf[zip64LocOffset + 1] === 0x4b &&
      tailBuf[zip64LocOffset + 2] === 0x06 &&
      tailBuf[zip64LocOffset + 3] === 0x07
    ) {
      const z64EocdAbs = Number(tailView.getBigUint64(zip64LocOffset + 8, true));
      const z64Buf = new Uint8Array(await file.slice(z64EocdAbs, z64EocdAbs + 56).arrayBuffer());
      const z64View = new DataView(z64Buf.buffer);
      if (z64View.getUint32(0, true) === 0x06064b50) {
        cdSize = Number(z64View.getBigUint64(40, true));
        cdOffset = Number(z64View.getBigUint64(48, true));
      }
    }
  }

  const cdBuf = new Uint8Array(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const cdView = new DataView(cdBuf.buffer);
  const decoder = new TextDecoder('utf-8');

  let pos = 0;
  let targetEntry: {
    name: string;
    compressionMethod: number;
    compressedSize: number;
    localHeaderOffset: number;
  } | null = null;

  while (pos + 46 <= cdBuf.length) {
    if (cdView.getUint32(pos, true) !== 0x02014b50) break;
    const compressionMethod = cdView.getUint16(pos + 10, true);
    let compressedSize = cdView.getUint32(pos + 20, true);
    const nameLen = cdView.getUint16(pos + 28, true);
    const extraLen = cdView.getUint16(pos + 30, true);
    const commentLen = cdView.getUint16(pos + 32, true);
    let localHeaderOffset = cdView.getUint32(pos + 42, true);

    const name = decoder.decode(cdBuf.subarray(pos + 46, pos + 46 + nameLen));

    // Check Zip64 extra field if needed
    if (compressedSize === 0xffffffff || localHeaderOffset === 0xffffffff) {
      let exPos = pos + 46 + nameLen;
      const exEnd = exPos + extraLen;
      while (exPos + 4 <= exEnd) {
        const headerId = cdView.getUint16(exPos, true);
        const dataSize = cdView.getUint16(exPos + 2, true);
        if (headerId === 0x0001) {
          let fieldPos = exPos + 4;
          const uncompressed32 = cdView.getUint32(pos + 24, true);
          if (uncompressed32 === 0xffffffff) fieldPos += 8;
          if (compressedSize === 0xffffffff && fieldPos + 8 <= exPos + 4 + dataSize) {
            compressedSize = Number(cdView.getBigUint64(fieldPos, true));
            fieldPos += 8;
          }
          if (localHeaderOffset === 0xffffffff && fieldPos + 8 <= exPos + 4 + dataSize) {
            localHeaderOffset = Number(cdView.getBigUint64(fieldPos, true));
          }
          break;
        }
        exPos += 4 + dataSize;
      }
    }

    if (name.endsWith('/data.pkl') || name === 'data.pkl') {
      targetEntry = { name, compressionMethod, compressedSize, localHeaderOffset };
      break;
    }
    if (!targetEntry && name.endsWith('.pkl')) {
      targetEntry = { name, compressionMethod, compressedSize, localHeaderOffset };
    }

    pos += 46 + nameLen + extraLen + commentLen;
  }

  if (!targetEntry) {
    throw new Error('Tidak ditemukan data.pkl di dalam file .pt. Pastikan file merupakan checkpoint PyTorch/YOLO.');
  }

  // Read local file header to find exact start of compressed payload
  const lfhBuf = new Uint8Array(
    await file.slice(targetEntry.localHeaderOffset, targetEntry.localHeaderOffset + 30).arrayBuffer()
  );
  const lfhView = new DataView(lfhBuf.buffer);
  if (lfhView.getUint32(0, true) !== 0x04034b50) {
    throw new Error('Header entri ZIP di dalam file .pt tidak valid.');
  }
  const lfhNameLen = lfhView.getUint16(26, true);
  const lfhExtraLen = lfhView.getUint16(28, true);
  const dataStart = targetEntry.localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;

  const compressedBytes = new Uint8Array(
    await file.slice(dataStart, dataStart + targetEntry.compressedSize).arrayBuffer()
  );

  if (targetEntry.compressionMethod === 0) {
    return compressedBytes;
  }
  if (targetEntry.compressionMethod === 8) {
    return inflateSync(compressedBytes);
  }
  throw new Error(`Metode kompresi ZIP (${targetEntry.compressionMethod}) tidak didukung.`);
}

type PickleValue =
  | null
  | boolean
  | number
  | string
  | bigint
  | PickleValue[]
  | Record<string, unknown>
  | Map<unknown, unknown>
  | { __pyObject__: string; state?: unknown; args?: unknown[] };

const MARK = Symbol('PICKLE_MARK');

function toRecordOrObject(val: unknown): Record<string, unknown> | null {
  if (!val || typeof val !== 'object') return null;
  if (val instanceof Map) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of val.entries()) {
      out[String(k)] = v;
    }
    return out;
  }
  return val as Record<string, unknown>;
}

/**
 * Lightweight Python Pickle protocol 2-5 reader in TypeScript.
 * Decodes dicts, lists, tuples, strings, ints, and PyTorch/YOLO object states safely.
 */
function parsePythonPickle(bytes: Uint8Array): unknown {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const utf8 = new TextDecoder('utf-8');
  const latin1 = new TextDecoder('latin1');
  let offset = 0;

  const stack: unknown[] = [];
  const memo = new Map<number, unknown>();
  let memoIndex = 0;

  const readByte = () => bytes[offset++];
  const readUint16 = () => {
    const v = view.getUint16(offset, true);
    offset += 2;
    return v;
  };
  const readInt32 = () => {
    const v = view.getInt32(offset, true);
    offset += 4;
    return v;
  };
  const readUint32 = () => {
    const v = view.getUint32(offset, true);
    offset += 4;
    return v;
  };
  const readUint64 = () => {
    const v = Number(view.getBigUint64(offset, true));
    offset += 8;
    return v;
  };
  const readFloat64 = () => {
    const v = view.getFloat64(offset, false);
    offset += 8;
    return v;
  };
  const readLine = () => {
    const start = offset;
    while (offset < bytes.length && bytes[offset] !== 0x0a) offset++;
    const str = utf8.decode(bytes.subarray(start, offset));
    if (bytes[offset] === 0x0a) offset++;
    return str;
  };
  const readBytes = (len: number) => {
    const slice = bytes.subarray(offset, offset + len);
    offset += len;
    return slice;
  };

  const popMark = (): unknown[] => {
    const idx = stack.lastIndexOf(MARK);
    if (idx === -1) return [];
    const items = stack.splice(idx + 1);
    stack.pop(); // remove MARK
    return items;
  };

  const applyBuild = (target: unknown, state: unknown) => {
    if (target && typeof target === 'object') {
      const stateObj = toRecordOrObject(state);
      if (stateObj) {
        Object.assign(target as Record<string, unknown>, stateObj);
      } else if (Array.isArray(state) && state.length === 2 && state[0] && typeof state[0] === 'object') {
        Object.assign(target as Record<string, unknown>, toRecordOrObject(state[0]) || {});
      } else {
        (target as Record<string, unknown>).__state__ = state;
      }
    }
  };

  const setItemsOn = (dict: unknown, kvPairs: unknown[]) => {
    if (dict instanceof Map) {
      for (let i = 0; i + 1 < kvPairs.length; i += 2) {
        dict.set(kvPairs[i], kvPairs[i + 1]);
      }
    } else if (dict && typeof dict === 'object') {
      const rec = dict as Record<string, unknown>;
      for (let i = 0; i + 1 < kvPairs.length; i += 2) {
        rec[String(kvPairs[i])] = kvPairs[i + 1];
      }
    }
  };

  let steps = 0;
  const maxSteps = 2_000_000;

  while (offset < bytes.length && steps++ < maxSteps) {
    const op = readByte();
    switch (op) {
      case 0x80: // PROTO
        readByte();
        break;
      case 0x95: // FRAME (protocol 4+)
        offset += 8;
        break;
      case 0x2e: // STOP
        return stack.pop();
      case 0x28: // MARK
        stack.push(MARK);
        break;
      case 0x7d: // EMPTY_DICT
        stack.push(new Map<unknown, unknown>());
        break;
      case 0x5d: // EMPTY_LIST
        stack.push([]);
        break;
      case 0x29: // EMPTY_TUPLE
        stack.push([]);
        break;
      case 0x8f: // EMPTY_SET
        stack.push([]);
        break;
      case 0x4e: // NONE
        stack.push(null);
        break;
      case 0x88: // NEWTRUE
        stack.push(true);
        break;
      case 0x89: // NEWFALSE
        stack.push(false);
        break;
      case 0x4b: // BININT1
        stack.push(readByte());
        break;
      case 0x4d: // BININT2
        stack.push(readUint16());
        break;
      case 0x4a: // BININT
        stack.push(readInt32());
        break;
      case 0x49: { // INT (text)
        const s = readLine();
        if (s === '01') stack.push(true);
        else if (s === '00') stack.push(false);
        else stack.push(Number.parseInt(s, 10));
        break;
      }
      case 0x8a: { // LONG1
        const len = readByte();
        const b = readBytes(len);
        let val = 0n;
        for (let i = len - 1; i >= 0; i--) {
          val = (val << 8n) | BigInt(b[i]);
        }
        if (len > 0 && (b[len - 1] & 0x80) !== 0) {
          val -= 1n << BigInt(len * 8);
        }
        stack.push(Number(val));
        break;
      }
      case 0x8b: { // LONG4
        const len = readInt32();
        readBytes(Math.max(0, len));
        stack.push(0);
        break;
      }
      case 0x47: // BINFLOAT
        stack.push(readFloat64());
        break;
      case 0x46: // FLOAT (text)
        stack.push(Number.parseFloat(readLine()));
        break;
      case 0x8c: { // SHORT_BINUNICODE
        const len = readByte();
        stack.push(utf8.decode(readBytes(len)));
        break;
      }
      case 0x58: { // BINUNICODE
        const len = readUint32();
        stack.push(utf8.decode(readBytes(len)));
        break;
      }
      case 0x8d: { // BINUNICODE8
        const len = readUint64();
        stack.push(utf8.decode(readBytes(len)));
        break;
      }
      case 0x55: { // SHORT_BINSTRING
        const len = readByte();
        stack.push(latin1.decode(readBytes(len)));
        break;
      }
      case 0x54: { // BINSTRING
        const len = readInt32();
        stack.push(latin1.decode(readBytes(len)));
        break;
      }
      case 0x53: { // STRING
        const raw = readLine();
        stack.push(raw.slice(1, -1));
        break;
      }
      case 0x56: // UNICODE
        stack.push(readLine());
        break;
      case 0x43: { // SHORT_BINBYTES
        const len = readByte();
        stack.push(readBytes(len));
        break;
      }
      case 0x42: { // BINBYTES
        const len = readUint32();
        stack.push(readBytes(len));
        break;
      }
      case 0x8e: { // BINBYTES8
        const len = readUint64();
        stack.push(readBytes(len));
        break;
      }
      case 0x96: { // BYTEARRAY8
        const len = readUint64();
        stack.push(readBytes(len));
        break;
      }
      case 0x85: { // TUPLE1
        const a = stack.pop();
        stack.push([a]);
        break;
      }
      case 0x86: { // TUPLE2
        const b = stack.pop();
        const a = stack.pop();
        stack.push([a, b]);
        break;
      }
      case 0x87: { // TUPLE3
        const c = stack.pop();
        const b = stack.pop();
        const a = stack.pop();
        stack.push([a, b, c]);
        break;
      }
      case 0x74: // TUPLE
        stack.push(popMark());
        break;
      case 0x6c: // LIST
        stack.push(popMark());
        break;
      case 0x64: { // DICT
        const items = popMark();
        const m = new Map<unknown, unknown>();
        setItemsOn(m, items);
        stack.push(m);
        break;
      }
      case 0x90: { // ADDITEMS
        const items = popMark();
        const target = stack[stack.length - 1];
        if (Array.isArray(target)) target.push(...items);
        break;
      }
      case 0x61: { // APPEND
        const item = stack.pop();
        const target = stack[stack.length - 1];
        if (Array.isArray(target)) target.push(item);
        break;
      }
      case 0x65: { // APPENDS
        const items = popMark();
        const target = stack[stack.length - 1];
        if (Array.isArray(target)) target.push(...items);
        break;
      }
      case 0x73: { // SETITEM
        const val = stack.pop();
        const key = stack.pop();
        const target = stack[stack.length - 1];
        setItemsOn(target, [key, val]);
        break;
      }
      case 0x75: { // SETITEMS
        const items = popMark();
        const target = stack[stack.length - 1];
        setItemsOn(target, items);
        break;
      }
      case 0x63: { // GLOBAL
        const mod = readLine();
        const name = readLine();
        stack.push({ __pyGlobal__: `${mod}.${name}` });
        break;
      }
      case 0x93: { // STACK_GLOBAL
        const name = String(stack.pop() ?? '');
        const mod = String(stack.pop() ?? '');
        stack.push({ __pyGlobal__: `${mod}.${name}` });
        break;
      }
      case 0x52: { // REDUCE
        const args = stack.pop();
        const func = stack.pop() as { __pyGlobal__?: string } | undefined;
        const gName = func?.__pyGlobal__ ?? 'object';
        if (gName === 'collections.OrderedDict' || gName === 'collections.defaultdict') {
          const m = new Map<unknown, unknown>();
          if (Array.isArray(args) && Array.isArray(args[0])) {
            for (const pair of args[0]) {
              if (Array.isArray(pair) && pair.length >= 2) {
                m.set(pair[0], pair[1]);
              }
            }
          }
          stack.push(m);
        } else if (gName === 'types.SimpleNamespace' && Array.isArray(args) && args[0]) {
          stack.push({ __pyObject__: gName, ...(toRecordOrObject(args[0]) || {}) });
        } else {
          stack.push({ __pyObject__: gName, __args__: args });
        }
        break;
      }
      case 0x81: { // NEWOBJ
        const args = stack.pop();
        const cls = stack.pop() as { __pyGlobal__?: string } | undefined;
        stack.push({ __pyObject__: cls?.__pyGlobal__ ?? 'object', __args__: args });
        break;
      }
      case 0x92: { // NEWOBJ_EX
        const kwargs = stack.pop();
        const args = stack.pop();
        const cls = stack.pop() as { __pyGlobal__?: string } | undefined;
        stack.push({ __pyObject__: cls?.__pyGlobal__ ?? 'object', __args__: args, __kwargs__: kwargs });
        break;
      }
      case 0x62: { // BUILD
        const state = stack.pop();
        const inst = stack[stack.length - 1];
        applyBuild(inst, state);
        break;
      }
      case 0x69: { // INST
        const mod = readLine();
        const name = readLine();
        const args = popMark();
        stack.push({ __pyObject__: `${mod}.${name}`, __args__: args });
        break;
      }
      case 0x6f: { // OBJ
        const items = popMark();
        const cls = items[0] as { __pyGlobal__?: string } | undefined;
        stack.push({ __pyObject__: cls?.__pyGlobal__ ?? 'object', __args__: items.slice(1) });
        break;
      }
      case 0x51: { // BINPERSID (PyTorch storage reference)
        const pid = stack.pop();
        stack.push({ __pyStorage__: pid });
        break;
      }
      case 0x50: // PERSID
        stack.push({ __pyStorage__: readLine() });
        break;
      case 0x94: // MEMOIZE
        memo.set(memoIndex++, stack[stack.length - 1]);
        break;
      case 0x71: { // BINPUT
        const idx = readByte();
        memo.set(idx, stack[stack.length - 1]);
        break;
      }
      case 0x72: { // LONG_BINPUT
        const idx = readUint32();
        memo.set(idx, stack[stack.length - 1]);
        break;
      }
      case 0x70: { // PUT
        const idx = Number.parseInt(readLine(), 10);
        memo.set(idx, stack[stack.length - 1]);
        break;
      }
      case 0x68: // BINGET
        stack.push(memo.get(readByte()));
        break;
      case 0x6a: // LONG_BINGET
        stack.push(memo.get(readUint32()));
        break;
      case 0x67: // GET
        stack.push(memo.get(Number.parseInt(readLine(), 10)));
        break;
      case 0x30: // POP
        stack.pop();
        break;
      case 0x31: // POP_MARK
        popMark();
        break;
      case 0x32: // DUP
        stack.push(stack[stack.length - 1]);
        break;
      default:
        throw new Error(`Opcode Pickle tidak dikenal: 0x${op.toString(16)} pada offset ${offset - 1}`);
    }
  }

  return stack.pop();
}

function normalizeClassCollection(candidate: unknown): PtClassEntry[] | null {
  if (!candidate) return null;

  if (Array.isArray(candidate)) {
    const validStrings = candidate.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    if (validStrings.length > 0 && validStrings.length === candidate.length) {
      return validStrings.map((name, idx) => ({ id: idx, name: name.trim() }));
    }
    return null;
  }

  if (candidate instanceof Map) {
    const entries: PtClassEntry[] = [];
    for (const [k, v] of candidate.entries()) {
      const id = typeof k === 'number' ? k : Number.parseInt(String(k), 10);
      if (!Number.isNaN(id) && typeof v === 'string' && v.trim().length > 0) {
        entries.push({ id, name: v.trim() });
      }
    }
    if (entries.length > 0) {
      entries.sort((a, b) => a.id - b.id);
      return entries;
    }
  }

  if (typeof candidate === 'object') {
    const rec = candidate as Record<string, unknown>;
    const entries: PtClassEntry[] = [];
    for (const [k, v] of Object.entries(rec)) {
      if (k.startsWith('__')) continue;
      const id = Number.parseInt(k, 10);
      if (!Number.isNaN(id) && typeof v === 'string' && v.trim().length > 0) {
        entries.push({ id, name: v.trim() });
      }
    }
    if (entries.length > 0) {
      entries.sort((a, b) => a.id - b.id);
      return entries;
    }

    // Handle label_to_idx / class_to_idx mapping ({ "botol": 0, "snack": 1 })
    const reverseEntries: PtClassEntry[] = [];
    for (const [k, v] of Object.entries(rec)) {
      if (k.startsWith('__')) continue;
      if (typeof v === 'number' && Number.isInteger(v) && v >= 0) {
        reverseEntries.push({ id: v, name: k.trim() });
      }
    }
    if (reverseEntries.length > 0) {
      reverseEntries.sort((a, b) => a.id - b.id);
      return reverseEntries;
    }
  }

  return null;
}

function getProp(obj: unknown, key: string): unknown {
  if (!obj || typeof obj !== 'object') return undefined;
  if (obj instanceof Map) return obj.get(key);
  return (obj as Record<string, unknown>)[key];
}

function findClassesAndMeta(root: unknown): {
  classes: PtClassEntry[];
  task?: string;
  imgsz?: number;
  epoch?: number;
} {
  let classes: PtClassEntry[] | null = null;
  let task: string | undefined;
  let imgsz: number | undefined;
  let epoch: number | undefined;

  // Priority paths commonly used in YOLOv8 / YOLOv5 / Ultralytics / PyTorch checkpoints
  const modelObj = getProp(root, 'model') ?? getProp(root, 'ema');
  const trainArgs = getProp(root, 'train_args') ?? getProp(modelObj, 'args');
  const yamlObj = getProp(modelObj, 'yaml');

  const rawEpoch = getProp(root, 'epoch');
  if (typeof rawEpoch === 'number' && rawEpoch >= 0) epoch = rawEpoch;

  const rawTask = getProp(modelObj, 'task') ?? getProp(trainArgs, 'task') ?? getProp(root, 'task');
  if (typeof rawTask === 'string') task = rawTask;

  const rawImgsz = getProp(trainArgs, 'imgsz') ?? getProp(modelObj, 'imgsz');
  if (typeof rawImgsz === 'number') imgsz = rawImgsz;
  else if (Array.isArray(rawImgsz) && typeof rawImgsz[0] === 'number') imgsz = rawImgsz[0];

  const priorityCandidates = [
    getProp(modelObj, 'names'),
    getProp(root, 'names'),
    getProp(yamlObj, 'names'),
    getProp(root, 'classes'),
    getProp(root, 'class_names'),
    getProp(root, 'labels'),
    getProp(root, 'id2label'),
    getProp(root, 'idx_to_class'),
    getProp(root, 'class_to_idx'),
  ];

  for (const candidate of priorityCandidates) {
    const parsed = normalizeClassCollection(candidate);
    if (parsed && parsed.length > 0) {
      classes = parsed;
      break;
    }
  }

  // Fallback BFS scan for `names`, `classes`, or `id2label` anywhere in nested state
  if (!classes) {
    const visited = new Set<unknown>();
    const queue: unknown[] = [root];
    const targetKeys = ['names', 'classes', 'class_names', 'labels', 'id2label', 'idx_to_class'];

    while (queue.length > 0 && !classes) {
      const curr = queue.shift();
      if (!curr || typeof curr !== 'object' || visited.has(curr)) continue;
      visited.add(curr);

      for (const key of targetKeys) {
        const val = getProp(curr, key);
        const parsed = normalizeClassCollection(val);
        if (parsed && parsed.length > 0) {
          classes = parsed;
          break;
        }
      }
      if (classes) break;

      if (curr instanceof Map) {
        for (const v of curr.values()) {
          if (v && typeof v === 'object') queue.push(v);
        }
      } else if (Array.isArray(curr)) {
        for (const v of curr) {
          if (v && typeof v === 'object') queue.push(v);
        }
      } else {
        for (const [k, v] of Object.entries(curr as Record<string, unknown>)) {
          if (k === 'state_dict' || k === 'optimizer' || k === 'model_state_dict') continue;
          if (v && typeof v === 'object') queue.push(v);
        }
      }
    }
  }

  return {
    classes: classes ?? [],
    task,
    imgsz,
    epoch,
  };
}

export async function parsePtModelFile(file: File): Promise<PtModelInfo> {
  const pklBytes = await extractPklBytesFromPtFile(file);
  const decoded = parsePythonPickle(pklBytes);
  const { classes, task, imgsz, epoch } = findClassesAndMeta(decoded);

  if (classes.length === 0) {
    throw new Error(
      'File .pt berhasil dibaca, tetapi daftar kelas (names/classes) tidak ditemukan di metadata model. Anda tetap dapat mengambil kelas dari server yolo_api lokal.'
    );
  }

  return {
    fileName: file.name,
    fileSize: file.size,
    loadedAt: new Date().toISOString(),
    classes,
    task,
    imgsz,
    epoch,
    source: 'file',
  };
}
