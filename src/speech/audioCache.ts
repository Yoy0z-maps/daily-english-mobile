import AsyncStorage from '@react-native-async-storage/async-storage';

import { audioCacheFileName, audioCacheStem } from './audioSelection';
import type { TtsTarget, VoiceKey } from './types';

// TTS files are shared static resources, not learning records, so caching them is allowed (PRD 4.11).
const INDEX_STORAGE_KEY = 'daily-english-audio-cache-index-v1';
const MAX_CACHE_BYTES = 30 * 1024 * 1024;

type CacheEntry = { size: number; lastUsedAt: number };
type CacheIndex = Record<string, CacheEntry>;

type FileSystemModule = typeof import('expo-file-system');

// Loaded on first use so screens and tests that never play audio do not touch the native module.
const loadFileSystem = () => require('expo-file-system') as FileSystemModule;

let indexPromise: Promise<CacheIndex> | null = null;
const inFlight = new Map<string, Promise<{ uri: string; cached: boolean }>>();

const getAudioDirectory = () => {
  const { Directory, Paths } = loadFileSystem();
  const directory = new Directory(Paths.cache, 'audio');
  if (!directory.exists) {
    directory.create({ intermediates: true, idempotent: true });
  }
  return directory;
};

const loadIndex = () => {
  if (!indexPromise) {
    indexPromise = (async () => {
      const { File } = loadFileSystem();
      const directory = getAudioDirectory();
      let stored: CacheIndex = {};
      try {
        stored = JSON.parse((await AsyncStorage.getItem(INDEX_STORAGE_KEY)) ?? '{}') as CacheIndex;
      } catch {
        stored = {};
      }

      // Reconcile with disk: the OS may have cleared the cache, or the index may be missing files.
      const index: CacheIndex = {};
      for (const item of directory.list()) {
        if (!(item instanceof File) || !item.name.endsWith('.mp3')) continue;
        index[item.name] = { size: item.size ?? 0, lastUsedAt: stored[item.name]?.lastUsedAt ?? 0 };
      }
      return index;
    })();
  }
  return indexPromise;
};

const saveIndex = (index: CacheIndex) =>
  AsyncStorage.setItem(INDEX_STORAGE_KEY, JSON.stringify(index)).catch(() => undefined);

const deleteQuietly = (name: string) => {
  const { File } = loadFileSystem();
  try {
    const file = new File(getAudioDirectory(), name);
    if (file.exists) file.delete();
  } catch {
    // A file that cannot be deleted now is retried on the next eviction.
  }
};

const evict = (index: CacheIndex, keep: string) => {
  let total = Object.values(index).reduce((sum, entry) => sum + entry.size, 0);
  const oldestFirst = Object.entries(index)
    .filter(([name]) => name !== keep)
    .sort(([, left], [, right]) => left.lastUsedAt - right.lastUsedAt);

  for (const [name, entry] of oldestFirst) {
    if (total <= MAX_CACHE_BYTES) break;
    deleteQuietly(name);
    delete index[name];
    total -= entry.size;
  }
};

/** Returns a local file URI for the audio, downloading it once. */
export const getCachedAudioUri = (input: {
  contentId: number;
  target: TtsTarget;
  voice: VoiceKey;
  version: number;
  url: string;
}) => {
  const name = audioCacheFileName(input.contentId, input.target, input.voice, input.version);
  const pending = inFlight.get(name);
  if (pending) return pending;

  const task = (async () => {
    const { File } = loadFileSystem();
    const index = await loadIndex();
    const directory = getAudioDirectory();
    const file = new File(directory, name);

    if (file.exists && (file.size ?? 0) > 0) {
      index[name] = { size: file.size ?? 0, lastUsedAt: Date.now() };
      void saveIndex(index);
      return { uri: file.uri, cached: true };
    }

    // A new version replaces older ones of the same content, target and voice.
    const stemPrefix = `${audioCacheStem(input.contentId, input.target, input.voice)}-v`;
    for (const existing of Object.keys(index)) {
      if (existing.startsWith(stemPrefix) && existing !== name) {
        deleteQuietly(existing);
        delete index[existing];
      }
    }

    try {
      const downloaded = await File.downloadFileAsync(input.url, file, { idempotent: true });
      index[name] = { size: downloaded.size ?? 0, lastUsedAt: Date.now() };
      evict(index, name);
      await saveIndex(index);
      return { uri: downloaded.uri, cached: false };
    } catch (error) {
      deleteQuietly(name);
      delete index[name];
      throw error;
    }
  })().finally(() => inFlight.delete(name));

  inFlight.set(name, task);
  return task;
};
