// ══════════════════════════════════════════════════════════
//  سیستم ذخیره‌سازی محلی سالن کنفرانس (بهینه برای سرعت)
// ══════════════════════════════════════════════════════════

import AsyncStorage from '@react-native-async-storage/async-storage';
import type {
  UserProfile, Room, ChatMessage, MaterialFile,
  HandRaise, Participant, AttendanceRecord, Quiz, UserScore
} from './lib.conference.types';

export const StorageKeys = {
  PROFILE: '@mizan_conf_profile',
  ROOMS: '@mizan_conf_rooms',
  CHAT_PREFIX: '@mizan_conf_chat_',
  MATERIALS_PREFIX: '@mizan_conf_materials_',
  PARTICIPANTS_PREFIX: '@mizan_conf_participants_',
  HAND_RAISES_PREFIX: '@mizan_conf_handraises_',
  ATTENDANCE_PREFIX: '@mizan_conf_attendance_',
  SCORES_PREFIX: '@mizan_conf_scores_',
  QUIZZES_PREFIX: '@mizan_conf_quizzes_',
  SETTINGS: '@mizan_conf_settings',
  LIVEKIT_SETTINGS: '@mizan_conf_livekit_settings',
  RECENT_ROOMS: '@mizan_conf_recent_rooms',
  FAVORITES: '@mizan_conf_favorites',
};

// Cache در حافظه (برای سرعت آنی)
const memoryCache = new Map<string, any>();
const cacheTimestamps = new Map<string, number>();
const CACHE_TTL = 60000; // 60 seconds

export const Storage = {
  // خواندن با cache
  async get<T>(key: string): Promise<T | null> {
    // چک cache
    const cachedAt = cacheTimestamps.get(key) || 0;
    if (memoryCache.has(key) && Date.now() - cachedAt < CACHE_TTL) {
      return memoryCache.get(key) as T;
    }
    // خواندن از AsyncStorage
    try {
      const value = await AsyncStorage.getItem(key);
      if (value) {
        const parsed = JSON.parse(value);
        memoryCache.set(key, parsed);
        cacheTimestamps.set(key, Date.now());
        return parsed as T;
      }
    } catch (e) {
      console.log('[Storage] get error:', key, e);
    }
    return null;
  },

  // نوشتن با cache
  async set<T>(key: string, value: T): Promise<void> {
    memoryCache.set(key, value);
    cacheTimestamps.set(key, Date.now());
    try {
      await AsyncStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      console.log('[Storage] set error:', key, e);
    }
  },

  // حذف
  async remove(key: string): Promise<void> {
    memoryCache.delete(key);
    cacheTimestamps.delete(key);
    try {
      await AsyncStorage.removeItem(key);
    } catch (e) {
      console.log('[Storage] remove error:', key, e);
    }
  },

  // پاک کردن cache (برای آزاد کردن حافظه)
  clearCache(): void {
    memoryCache.clear();
    cacheTimestamps.clear();
  },

  // پاک کردن همه داده‌ها
  async clearAll(): Promise<void> {
    memoryCache.clear();
    cacheTimestamps.clear();
    try {
      const keys = await AsyncStorage.getAllKeys();
      const confKeys = keys.filter(k => k.startsWith('@mizan_conf_'));
      await AsyncStorage.multiRemove(confKeys);
    } catch (e) {
      console.log('[Storage] clearAll error:', e);
    }
  },
};

// ══════════════════════════════════════════════════════════
//  توابع اختصاصی برای هر نوع داده
// ══════════════════════════════════════════════════════════

export const ProfileStorage = {
  async get(): Promise<UserProfile | null> {
    return Storage.get<UserProfile>(StorageKeys.PROFILE);
  },
  async set(profile: UserProfile): Promise<void> {
    await Storage.set(StorageKeys.PROFILE, profile);
  },
  async update(updates: Partial<UserProfile>): Promise<UserProfile | null> {
    const current = await this.get();
    if (!current) return null;
    const updated = { ...current, ...updates, lastLogin: Date.now() };
    await this.set(updated);
    return updated;
  },
};

export const RoomStorage = {
  async getAll(): Promise<Room[]> {
    return (await Storage.get<Room[]>(StorageKeys.ROOMS)) || [];
  },
  async getById(roomId: string): Promise<Room | null> {
    const rooms = await this.getAll();
    return rooms.find(r => r.id === roomId) || null;
  },
  async getByType(type: string): Promise<Room[]> {
    const rooms = await this.getAll();
    return rooms.filter(r => r.type === type);
  },
  async create(room: Room): Promise<Room> {
    const rooms = await this.getAll();
    const updated = [room, ...rooms];
    await Storage.set(StorageKeys.ROOMS, updated);
    return room;
  },
  async update(roomId: string, updates: Partial<Room>): Promise<Room | null> {
    const rooms = await this.getAll();
    const idx = rooms.findIndex(r => r.id === roomId);
    if (idx === -1) return null;
    rooms[idx] = { ...rooms[idx], ...updates };
    await Storage.set(StorageKeys.ROOMS, rooms);
    return rooms[idx];
  },
  async delete(roomId: string): Promise<boolean> {
    const rooms = await this.getAll();
    const filtered = rooms.filter(r => r.id !== roomId);
    if (filtered.length === rooms.length) return false;
    await Storage.set(StorageKeys.ROOMS, filtered);
    // پاک کردن داده‌های مرتبط
    await Storage.remove(StorageKeys.CHAT_PREFIX + roomId);
    await Storage.remove(StorageKeys.MATERIALS_PREFIX + roomId);
    await Storage.remove(StorageKeys.PARTICIPANTS_PREFIX + roomId);
    await Storage.remove(StorageKeys.HAND_RAISES_PREFIX + roomId);
    return true;
  },
};

export const ChatStorage = {
  async getMessages(roomId: string): Promise<ChatMessage[]> {
    return (await Storage.get<ChatMessage[]>(StorageKeys.CHAT_PREFIX + roomId)) || [];
  },
  async addMessage(roomId: string, message: ChatMessage): Promise<void> {
    const messages = await this.getMessages(roomId);
    messages.push(message);
    // محدود کردن به 500 پیام آخر
    const trimmed = messages.slice(-500);
    await Storage.set(StorageKeys.CHAT_PREFIX + roomId, trimmed);
  },
  async clearMessages(roomId: string): Promise<void> {
    await Storage.remove(StorageKeys.CHAT_PREFIX + roomId);
  },
};

export const MaterialStorage = {
  async getMaterials(roomId: string): Promise<MaterialFile[]> {
    return (await Storage.get<MaterialFile[]>(StorageKeys.MATERIALS_PREFIX + roomId)) || [];
  },
  async addMaterial(roomId: string, file: MaterialFile): Promise<void> {
    const materials = await this.getMaterials(roomId);
    await Storage.set(StorageKeys.MATERIALS_PREFIX + roomId, [file, ...materials]);
  },
  async deleteMaterial(roomId: string, fileId: string): Promise<boolean> {
    const materials = await this.getMaterials(roomId);
    const filtered = materials.filter(m => m.id !== fileId);
    if (filtered.length === materials.length) return false;
    await Storage.set(StorageKeys.MATERIALS_PREFIX + roomId, filtered);
    return true;
  },
  async getByCategory(roomId: string, category: string): Promise<MaterialFile[]> {
    const materials = await this.getMaterials(roomId);
    if (category === 'همه') return materials;
    return materials.filter(m => m.category === category);
  },
};

export const HandRaiseStorage = {
  async getHandRaises(roomId: string): Promise<HandRaise[]> {
    return (await Storage.get<HandRaise[]>(StorageKeys.HAND_RAISES_PREFIX + roomId)) || [];
  },
  async addHandRaise(roomId: string, handRaise: HandRaise): Promise<void> {
    const list = await this.getHandRaises(roomId);
    await Storage.set(StorageKeys.HAND_RAISES_PREFIX + roomId, [...list, handRaise]);
  },
  async updateStatus(roomId: string, handRaiseId: string, status: HandRaise['status']): Promise<void> {
    const list = await this.getHandRaises(roomId);
    const updated = list.map(h => h.id === handRaiseId ? { ...h, status } : h);
    await Storage.set(StorageKeys.HAND_RAISES_PREFIX + roomId, updated);
  },
  async clearPending(roomId: string): Promise<void> {
    const list = await this.getHandRaises(roomId);
    const filtered = list.filter(h => h.status === 'pending');
    await Storage.set(StorageKeys.HAND_RAISES_PREFIX + roomId, filtered);
  },
};

export const ScoreStorage = {
  async getScore(userId: string): Promise<UserScore | null> {
    return Storage.get<UserScore>(StorageKeys.SCORES_PREFIX + userId);
  },
  async updateScore(userId: string, updates: Partial<UserScore>): Promise<UserScore | null> {
    const current = await this.getScore(userId);
    if (!current) return null;
    const updated = { ...current, ...updates, lastUpdated: Date.now() };
    await Storage.set(StorageKeys.SCORES_PREFIX + userId, updated);
    return updated;
  },
  async addPoints(userId: string, points: number, reason: string): Promise<void> {
    const current = await this.getScore(userId);
    if (!current) return;
    await this.updateScore(userId, {
      totalScore: current.totalScore + points,
    });
  },
  async getLeaderboard(): Promise<UserScore[]> {
    // گرفتن همه امتیازها (این یک راه‌حل ساده است)
    // در عمل باید از یک ساختار بهتر استفاده شود
    const keys = await AsyncStorage.getAllKeys();
    const scoreKeys = keys.filter(k => k.startsWith(StorageKeys.SCORES_PREFIX));
    const scores: UserScore[] = [];
    for (const key of scoreKeys) {
      const score = await Storage.get<UserScore>(key);
      if (score) scores.push(score);
    }
    return scores.sort((a, b) => b.totalScore - a.totalScore);
  },
};

export const AttendanceStorage = {
  async getAttendance(roomId: string): Promise<AttendanceRecord[]> {
    return (await Storage.get<AttendanceRecord[]>(StorageKeys.ATTENDANCE_PREFIX + roomId)) || [];
  },
  async recordJoin(roomId: string, record: AttendanceRecord): Promise<void> {
    const records = await this.getAttendance(roomId);
    await Storage.set(StorageKeys.ATTENDANCE_PREFIX + roomId, [...records, record]);
  },
  async recordLeave(roomId: string, userId: string): Promise<void> {
    const records = await this.getAttendance(roomId);
    const updated = records.map(r =>
      r.userId === userId && !r.leaveTime
        ? { ...r, leaveTime: Date.now(), duration: Date.now() - r.joinTime }
        : r
    );
    await Storage.set(StorageKeys.ATTENDANCE_PREFIX + roomId, updated);
  },
  async getAttendanceRate(userId: string): Promise<number> {
    const keys = await AsyncStorage.getAllKeys();
    const attendanceKeys = keys.filter(k => k.startsWith(StorageKeys.ATTENDANCE_PREFIX));
    let totalRooms = 0;
    let attendedRooms = 0;
    for (const key of attendanceKeys) {
      const records = await Storage.get<AttendanceRecord[]>(key);
      if (!records) continue;
      totalRooms++;
      if (records.some(r => r.userId === userId)) attendedRooms++;
    }
    return totalRooms > 0 ? (attendedRooms / totalRooms) * 100 : 0;
  },
};

export const RecentRoomsStorage = {
  async get(): Promise<string[]> {
    return (await Storage.get<string[]>(StorageKeys.RECENT_ROOMS)) || [];
  },
  async add(roomId: string): Promise<void> {
    const recent = await this.get();
    const filtered = recent.filter(id => id !== roomId);
    const updated = [roomId, ...filtered].slice(0, 20); // حداکثر 20 اتاق
    await Storage.set(StorageKeys.RECENT_ROOMS, updated);
  },
};

export const FavoritesStorage = {
  async get(): Promise<string[]> {
    return (await Storage.get<string[]>(StorageKeys.FAVORITES)) || [];
  },
  async toggle(roomId: string): Promise<boolean> {
    const favorites = await this.get();
    const idx = favorites.indexOf(roomId);
    if (idx >= 0) {
      favorites.splice(idx, 1);
      await Storage.set(StorageKeys.FAVORITES, favorites);
      return false;
    } else {
      favorites.push(roomId);
      await Storage.set(StorageKeys.FAVORITES, favorites);
      return true;
    }
  },
  async isFavorite(roomId: string): Promise<boolean> {
    const favorites = await this.get();
    return favorites.includes(roomId);
  },
};

// ══════════════════════════════════════════════════════════
//  تنظیمات LiveKit (URL و Token)
// ══════════════════════════════════════════════════════════
export const LiveKitSettingsStorage = {
  async get(): Promise<{ url: string; teacherToken: string; studentToken: string } | null> {
    return Storage.get<{ url: string; teacherToken: string; studentToken: string }>(StorageKeys.LIVEKIT_SETTINGS);
  },
  async set(settings: { url: string; teacherToken: string; studentToken: string }): Promise<void> {
    await Storage.set(StorageKeys.LIVEKIT_SETTINGS, settings);
  },
  async clear(): Promise<void> {
    await Storage.remove(StorageKeys.LIVEKIT_SETTINGS);
  },
};
