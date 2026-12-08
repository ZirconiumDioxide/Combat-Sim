// Persistent IndexedDB storage for Training Sessions, Named Fighter Library, and Highlight Reels
// Includes a transparent in-memory Map fallback for headless Node.js / Vitest environments.

import type { ArenaId, RulesetId, WeaponPresetId } from '../sim/types';
import type { HighlightReplayPacket } from '../rl/highlights';
import type { GenerationMetrics, TrainerConfig } from '../rl/trainer/types';

const DB_NAME = 'aegis_combat_lab_v1';
const DB_VERSION = 1;

export type StoreName = 'sessions' | 'fighters' | 'highlights';

export interface StoredHoFEntry {
  id: string;
  generation: number;
  elo: number;
  weights: number[];
  createdAt: number;
}

export interface StoredSpeciesState {
  theta: number[];
  prevGenWeights: number[];
  adamM: number[];
  adamV: number[];
  elo: number;
  bestElo: number;
  hof: StoredHoFEntry[];
}

export interface StoredSessionRecord {
  id: string;
  label: string;
  generation: number;
  updatedAt: number;
  totalSimSteps: number;
  totalBouts: number;
  config: TrainerConfig;
  redSpecies: StoredSpeciesState;
  blueSpecies: StoredSpeciesState;
  history: GenerationMetrics[];
  heatmapCells: number[];
  heatmapSamples: number;
}

export interface StoredFighterRecord {
  id: string;
  name: string;
  side: 'red' | 'blue';
  loadout: WeaponPresetId;
  rulesetId: RulesetId;
  arenaId: ArenaId;
  generation: number;
  elo: number;
  fullBodyUnlock: number;
  paramCount: number;
  weights: number[];
  createdAt: number;
  notes?: string;
}

export type StoredHighlightRecord = HighlightReplayPacket;

export class AegisDatabase {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private memSessions = new Map<string, StoredSessionRecord>();
  private memFighters = new Map<string, StoredFighterRecord>();
  private memHighlights = new Map<string, StoredHighlightRecord>();

  private hasIndexedDB(): boolean {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  }

  private openDB(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('sessions')) {
          db.createObjectStore('sessions', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('fighters')) {
          db.createObjectStore('fighters', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('highlights')) {
          db.createObjectStore('highlights', { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
    });
    return this.dbPromise;
  }

  private async putRecord(store: StoreName, value: { id: string }): Promise<void> {
    if (!this.hasIndexedDB()) {
      if (store === 'sessions') {
        this.memSessions.set(value.id, structuredClone(value as StoredSessionRecord));
      } else if (store === 'fighters') {
        this.memFighters.set(value.id, structuredClone(value as StoredFighterRecord));
      } else {
        this.memHighlights.set(value.id, structuredClone(value as StoredHighlightRecord));
      }
      return;
    }

    const db = await this.openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error(`Failed to put into ${store}`));
    });
  }

  private async getRecord<T>(store: StoreName, id: string): Promise<T | null> {
    if (!this.hasIndexedDB()) {
      if (store === 'sessions') {
        const found = this.memSessions.get(id);
        return found ? (structuredClone(found) as unknown as T) : null;
      }
      if (store === 'fighters') {
        const found = this.memFighters.get(id);
        return found ? (structuredClone(found) as unknown as T) : null;
      }
      const found = this.memHighlights.get(id);
      return found ? (structuredClone(found) as unknown as T) : null;
    }

    const db = await this.openDB();
    return new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).get(id);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error(`Failed to get from ${store}`));
    });
  }

  private async getAllRecords<T>(store: StoreName): Promise<T[]> {
    if (!this.hasIndexedDB()) {
      const raw: unknown[] =
        store === 'sessions'
          ? Array.from(this.memSessions.values())
          : store === 'fighters'
            ? Array.from(this.memFighters.values())
            : Array.from(this.memHighlights.values());
      return raw.map((item) => structuredClone(item) as T);
    }

    const db = await this.openDB();
    return new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error(`Failed to list ${store}`));
    });
  }

  private async deleteRecord(store: StoreName, id: string): Promise<void> {
    if (!this.hasIndexedDB()) {
      if (store === 'sessions') this.memSessions.delete(id);
      else if (store === 'fighters') this.memFighters.delete(id);
      else this.memHighlights.delete(id);
      return;
    }

    const db = await this.openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error(`Failed to delete from ${store}`));
    });
  }

  // --- Sessions ---
  public async saveSession(record: StoredSessionRecord): Promise<void> {
    await this.putRecord('sessions', record);
  }

  public async listSessions(): Promise<StoredSessionRecord[]> {
    const all = await this.getAllRecords<StoredSessionRecord>('sessions');
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  public async getLatestSession(): Promise<StoredSessionRecord | null> {
    const list = await this.listSessions();
    return list[0] ?? null;
  }

  public async deleteSession(id: string): Promise<void> {
    await this.deleteRecord('sessions', id);
  }

  // --- Fighter Library ---
  public async saveFighter(record: StoredFighterRecord): Promise<void> {
    await this.putRecord('fighters', record);
  }

  public async listFighters(): Promise<StoredFighterRecord[]> {
    const all = await this.getAllRecords<StoredFighterRecord>('fighters');
    return all.sort((a, b) => b.elo - a.elo || b.createdAt - a.createdAt);
  }

  public async getFighter(id: string): Promise<StoredFighterRecord | null> {
    return this.getRecord<StoredFighterRecord>('fighters', id);
  }

  public async deleteFighter(id: string): Promise<void> {
    await this.deleteRecord('fighters', id);
  }

  // --- Highlight Reels ---
  public async saveHighlight(record: StoredHighlightRecord): Promise<void> {
    await this.putRecord('highlights', record);
    // Keep top 24 highlights by excitement score / recency so storage stays lean
    const all = await this.listHighlights();
    if (all.length > 24) {
      const toPrune = all.slice(24);
      for (const old of toPrune) {
        await this.deleteRecord('highlights', old.id);
      }
    }
  }

  public async listHighlights(): Promise<StoredHighlightRecord[]> {
    const all = await this.getAllRecords<StoredHighlightRecord>('highlights');
    return all.sort(
      (a, b) => b.excitementScore - a.excitementScore || b.createdAt - a.createdAt,
    );
  }

  public async deleteHighlight(id: string): Promise<void> {
    await this.deleteRecord('highlights', id);
  }

  public async clearAll(): Promise<void> {
    if (!this.hasIndexedDB()) {
      this.memSessions.clear();
      this.memFighters.clear();
      this.memHighlights.clear();
      return;
    }
    const db = await this.openDB();
    for (const store of ['sessions', 'fighters', 'highlights'] as const) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error(`Failed to clear ${store}`));
      });
    }
  }
}

export const aegisDB = new AegisDatabase();
