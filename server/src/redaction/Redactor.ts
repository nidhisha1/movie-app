export interface Redactor {
  redact(text: string): Promise<string>;
}

export class NoopRedactor implements Redactor {
  async redact(text: string): Promise<string> { return text; }
}

export function createRedactor(provider: string): Redactor {
  switch (provider) {
    case 'noop':
    default:
      return new NoopRedactor();
  }
}
