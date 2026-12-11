jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const MB = 1024 * 1024;

type FakeDisk = { files: Map<string, number>; downloads: string[]; sizeByUrl: Map<string, number> };
const mockDisk: FakeDisk = { files: new Map(), downloads: [], sizeByUrl: new Map() };

jest.mock('expo-file-system', () => {
  class File {
    name: string;
    constructor(_directory: unknown, name: string) {
      this.name = name;
    }
    get exists() {
      return mockDisk.files.has(this.name);
    }
    get size() {
      return mockDisk.files.get(this.name) ?? 0;
    }
    get uri() {
      return `file:///cache/audio/${this.name}`;
    }
    delete() {
      mockDisk.files.delete(this.name);
    }
    static async downloadFileAsync(url: string, destination: File) {
      mockDisk.downloads.push(url);
      await Promise.resolve();
      mockDisk.files.set(destination.name, mockDisk.sizeByUrl.get(url) ?? 1000);
      return destination;
    }
  }
  class Directory {
    exists = true;
    create() {}
    list() {
      return [...mockDisk.files.keys()].map((name) => new File(this, name));
    }
  }
  return { File, Directory, Paths: { cache: {} } };
});

const loadCache = () => {
  let cacheModule: typeof import('@/speech/audioCache') | undefined;
  jest.isolateModules(() => {
    cacheModule = require('@/speech/audioCache');
  });
  return cacheModule!;
};

const request = (contentId: number, version = 1, target: 'sentence' | 'keyword' = 'sentence') => ({
  contentId,
  target,
  voice: 'female' as const,
  version,
  url: `https://cdn.test/${contentId}/${target}/v${version}.mp3`
});

beforeEach(async () => {
  mockDisk.files.clear();
  mockDisk.downloads = [];
  mockDisk.sizeByUrl.clear();
  await require('@react-native-async-storage/async-storage').clear();
});

describe('getCachedAudioUri', () => {
  it('downloads once, shares concurrent requests and then serves from cache', async () => {
    const { getCachedAudioUri } = loadCache();

    const [first, second] = await Promise.all([getCachedAudioUri(request(1)), getCachedAudioUri(request(1))]);
    expect(first).toEqual({ uri: 'file:///cache/audio/1-sentence-female-v1.mp3', cached: false });
    expect(second).toEqual(first);
    expect(mockDisk.downloads).toHaveLength(1);

    await expect(getCachedAudioUri(request(1))).resolves.toMatchObject({ cached: true });
    expect(mockDisk.downloads).toHaveLength(1);
  });

  it('replaces the previous version of the same content, target and voice', async () => {
    const { getCachedAudioUri } = loadCache();

    await getCachedAudioUri(request(1, 1));
    await getCachedAudioUri(request(1, 1, 'keyword'));
    await getCachedAudioUri(request(1, 2));

    expect([...mockDisk.files.keys()].sort()).toEqual(['1-keyword-female-v1.mp3', '1-sentence-female-v2.mp3']);
  });

  it('evicts the least recently used files past 30MB', async () => {
    const now = jest.spyOn(Date, 'now');
    const { getCachedAudioUri } = loadCache();
    for (const id of [1, 2, 3]) mockDisk.sizeByUrl.set(request(id).url, 12 * MB);

    now.mockReturnValue(1_000);
    await getCachedAudioUri(request(1));
    now.mockReturnValue(2_000);
    await getCachedAudioUri(request(2));
    now.mockReturnValue(3_000);
    await getCachedAudioUri(request(1)); // 1 is now more recent than 2
    now.mockReturnValue(4_000);
    await getCachedAudioUri(request(3)); // 36MB: drop 2

    expect([...mockDisk.files.keys()].sort()).toEqual(['1-sentence-female-v1.mp3', '3-sentence-female-v1.mp3']);
    now.mockRestore();
  });

  it('cleans up a failed download so the next play retries', async () => {
    const { getCachedAudioUri } = loadCache();
    const fileSystem = require('expo-file-system');
    const download = jest.spyOn(fileSystem.File, 'downloadFileAsync').mockRejectedValueOnce(new Error('offline'));

    await expect(getCachedAudioUri(request(1))).rejects.toThrow('offline');
    expect(mockDisk.files.size).toBe(0);

    download.mockRestore();
    await expect(getCachedAudioUri(request(1))).resolves.toMatchObject({ cached: false });
  });
});
