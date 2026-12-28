export type InvoicePayload = {
  planCode: string;
  userId: string;
  nonce: string;
};

export function encodeInvoicePayload(input: InvoicePayload): string {
  const payload = `v1:${input.planCode}:${input.userId}:${input.nonce}`;
  if (Buffer.byteLength(payload, "utf8") > 128) {
    throw new Error("invoice payload exceeds 128 bytes");
  }
  return payload;
}

export function decodeInvoicePayload(payload: string): InvoicePayload | null {
  const match = payload.match(/^v1:([A-Za-z0-9_-]{1,32}):([0-9]{1,20}):([A-Za-z0-9]{4,32})$/);
  if (!match) return null;
  return { planCode: match[1], userId: match[2], nonce: match[3] };
}

export function newNonce(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}
