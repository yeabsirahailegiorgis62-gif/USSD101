export function normalizeMessageSenderLabel(sender: string): string {
  return sender.trim() === 'CBE DEMO' ? 'CBE' : sender;
}

export function normalizeMessageDisplay(body: string): string {
  return body
    .replace(/^CBE\s+DEMO\s*\n+/i, '')
    .replace(/^CBE\s+DEMO\s+/i, '')
    .replace(/\bYour simulated transfer of\b/g, 'You have successfully transferred')
    .replace(
      /\s*-\s*External Demo Recipient\)\s*was processed in demo mode\./g,
      ') was completed.',
    )
    .replace(/\s+in demo mode\./g, '.');
}

export interface MessageLinkSegment {
  type: 'text' | 'receipt-link' | 'feedback-link';
  value: string;
}

export function tokenizeMessageLinks(body: string): MessageLinkSegment[] {
  const urlPattern = /(https:\/\/mbreciept\.cbe\.com\.et\/[^\s]+|https:\/\/forms\.gle\/[^\s]+)/g;
  const segments: MessageLinkSegment[] = [];
  let lastIndex = 0;

  for (const match of body.matchAll(urlPattern)) {
    const matchedUrl = match[0];
    const startIndex = match.index ?? 0;
    if (startIndex > lastIndex) {
      segments.push({ type: 'text', value: body.slice(lastIndex, startIndex) });
    }
    segments.push({
      type: matchedUrl.includes('mbreciept.cbe.com.et')
        ? 'receipt-link'
        : 'feedback-link',
      value: matchedUrl,
    });
    lastIndex = startIndex + matchedUrl.length;
  }

  if (lastIndex < body.length) {
    segments.push({ type: 'text', value: body.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ type: 'text', value: body }];
}
