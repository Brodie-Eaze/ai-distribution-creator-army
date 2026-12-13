jest.mock('react-native', () => ({ Platform: { OS: 'web' } }));
const loadPreview = () => jest.requireActual<typeof import('../src/lib/preview')>('../src/lib/preview');

describe('web preview token', () => {
  let url: string;
  let stored: string | null;
  beforeEach(() => {
    jest.resetModules();
    url = 'https://preview.test/app/?preview=signed.preview';
    stored = null;
    Object.defineProperty(globalThis, 'window', { configurable: true, value: {
      location: { get href() { return url; } },
      sessionStorage: { setItem: (_key: string, value: string) => { stored = value; }, getItem: () => stored },
      history: { replaceState: (_a: unknown, _b: string, path: string) => { url = 'https://preview.test' + path; } },
    } });
  });
  afterEach(() => { Reflect.deleteProperty(globalThis, 'window'); });
  it('keeps the URL token in memory and session storage while removing it from the address', () => {
    const { getPreviewToken } = loadPreview();
    expect(getPreviewToken()).toBe('signed.preview');
    expect(stored).toBe('signed.preview');
    expect(url).toBe('https://preview.test/app/');
    expect(getPreviewToken()).toBe('signed.preview');
    jest.resetModules();
    expect(loadPreview().getPreviewToken()).toBe('signed.preview');
  });
  it('has no token when opened without a console preview link', () => {
    url = 'https://preview.test/app/';
    expect(loadPreview().getPreviewToken()).toBeNull();
  });
  it('works in memory if session storage is unavailable', () => {
    Object.defineProperty(window, 'sessionStorage', { get() { throw new Error('Storage blocked'); } });
    expect(loadPreview().getPreviewToken()).toBe('signed.preview');
  });
});
