/** Minimal zero-dependency Protobuf wire reader for Anki collection.anki21b blobs */

export interface ProtoField {
  fieldNumber: number;
  wireType: number;
  varint?: number;
  bytes?: Uint8Array;
}

const utf8 = new TextDecoder('utf-8');

export function readProtobufFields(buf: Uint8Array): ProtoField[] {
  const fields: ProtoField[] = [];
  let pos = 0;

  const readVarint = (): number => {
    let result = 0n;
    let shift = 0n;
    while (pos < buf.length) {
      const b = buf[pos++];
      result |= BigInt(b & 0x7f) << shift;
      if ((b & 0x80) === 0) break;
      shift += 7n;
    }
    return Number(result);
  };

  while (pos < buf.length) {
    const tag = readVarint();
    if (tag === 0) break;
    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x7;

    if (wireType === 0) {
      fields.push({ fieldNumber, wireType, varint: readVarint() });
    } else if (wireType === 1) {
      const bytes = buf.subarray(pos, pos + 8);
      pos += 8;
      fields.push({ fieldNumber, wireType, bytes });
    } else if (wireType === 2) {
      const len = readVarint();
      const bytes = buf.subarray(pos, pos + len);
      pos += len;
      fields.push({ fieldNumber, wireType, bytes });
    } else if (wireType === 5) {
      const bytes = buf.subarray(pos, pos + 4);
      pos += 4;
      fields.push({ fieldNumber, wireType, bytes });
    } else {
      break;
    }
  }
  return fields;
}

export function decodeMediaEntriesProtobuf(buf: Uint8Array): Record<string, string> {
  const map: Record<string, string> = {};
  const outer = readProtobufFields(buf);
  let idx = 0;
  for (const f of outer) {
    if (f.fieldNumber === 1 && f.bytes) {
      const inner = readProtobufFields(f.bytes);
      const nameField = inner.find((x) => x.fieldNumber === 1 && x.bytes);
      if (nameField?.bytes) {
        map[String(idx)] = utf8.decode(nameField.bytes);
      }
      idx++;
    }
  }
  return map;
}

export function decodeNotetypeConfigProtobuf(buf: Uint8Array): {
  isCloze: boolean;
  css: string;
} {
  let isCloze = false;
  let css = '';
  for (const f of readProtobufFields(buf)) {
    if (f.fieldNumber === 1 && f.varint !== undefined) {
      isCloze = f.varint === 1;
    } else if (f.fieldNumber === 3 && f.bytes) {
      css = utf8.decode(f.bytes);
    }
  }
  return { isCloze, css };
}

export function decodeTemplateConfigProtobuf(buf: Uint8Array): {
  qfmt: string;
  afmt: string;
} {
  let qfmt = '';
  let afmt = '';
  for (const f of readProtobufFields(buf)) {
    if (f.fieldNumber === 1 && f.bytes) {
      qfmt = utf8.decode(f.bytes);
    } else if (f.fieldNumber === 2 && f.bytes) {
      afmt = utf8.decode(f.bytes);
    }
  }
  return { qfmt, afmt };
}
