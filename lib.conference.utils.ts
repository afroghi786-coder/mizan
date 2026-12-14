// ══════════════════════════════════════════════════════════
//  توابع کمکی سالن کنفرانس میزان
// ══════════════════════════════════════════════════════════

import type { FileType, RoomType, ClassMode } from './lib.conference.types';
import { MAX_FILE_SIZE } from './lib.conference.types';

// ══════════════════════════════════════════════════════════
//  توابع فرمت‌بندی
// ══════════════════════════════════════════════════════════

export const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
};

export const formatDuration = (ms: number): string => {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
};

export const formatTime = (timestamp: number): string => {
  const date = new Date(timestamp);
  const now = new Date();
  const diff = now.getTime() - timestamp;

  // کمتر از 1 دقیقه
  if (diff < 60000) return 'الان';
  // کمتر از 1 ساعت
  if (diff < 3600000) return `${Math.floor(diff / 60000)} دقیقه پیش`;
  // کمتر از 24 ساعت
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} ساعت پیش`;
  // کمتر از 7 روز
  if (diff < 604800000) return `${Math.floor(diff / 86400000)} روز پیش`;

  return date.toLocaleDateString('fa-IR');
};

export const formatDateTime = (timestamp: number): string => {
  return new Date(timestamp).toLocaleString('fa-IR');
};

// ══════════════════════════════════════════════════════════
//  توابع تشخیص نوع فایل
// ══════════════════════════════════════════════════════════

export const detectFileType = (fileName: string, mimeType: string): FileType => {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';

  if (ext === 'pdf' || mimeType.includes('pdf')) return 'pdf';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext) || mimeType.startsWith('image/')) return 'image';
  if (['mp4', 'webm', 'mov', 'avi', 'mkv'].includes(ext) || mimeType.startsWith('video/')) return 'video';
  if (['mp3', 'wav', 'ogg', 'm4a'].includes(ext) || mimeType.startsWith('audio/')) return 'audio';
  if (['ppt', 'pptx', 'odp'].includes(ext) || mimeType.includes('presentation')) return 'presentation';
  if (['doc', 'docx', 'txt', 'rtf', 'odt'].includes(ext) || mimeType.includes('document')) return 'document';

  return 'document';
};

export const getFileIcon = (type: FileType): string => {
  const icons: Record<FileType, string> = {
    pdf: '📄',
    image: '🖼️',
    video: '🎥',
    audio: '🎵',
    document: '📃',
    presentation: '📊',
  };
  return icons[type] || '📎';
};

// ══════════════════════════════════════════════════════════
//  توابع اعتبارسنجی
// ══════════════════════════════════════════════════════════

export const validateFile = (file: File): { valid: boolean; error?: string } => {
  if (file.size > MAX_FILE_SIZE) {
    return { valid: false, error: `حجم فایل نباید بیشتر از ${formatFileSize(MAX_FILE_SIZE)} باشد` };
  }
  if (file.size === 0) {
    return { valid: false, error: 'فایل خالی است' };
  }
  return { valid: true };
};

export const validateRoomName = (name: string): { valid: boolean; error?: string } => {
  if (!name || name.trim().length < 3) {
    return { valid: false, error: 'نام اتاق باید حداقل ۳ کاراکتر باشد' };
  }
  if (name.length > 100) {
    return { valid: false, error: 'نام اتاق نباید بیشتر از ۱۰۰ کاراکتر باشد' };
  }
  return { valid: true };
};

export const validateEmail = (email: string): boolean => {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
};

// ══════════════════════════════════════════════════════════
//  توابع تولید ID
// ══════════════════════════════════════════════════════════

export const generateId = (prefix: string = ''): string => {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 10);
  return prefix ? `${prefix}_${timestamp}_${random}` : `${timestamp}_${random}`;
};

export const generateRoomCode = (): string => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
};

// ══════════════════════════════════════════════════════════
//  توابع تبدیل فایل به Base64
// ══════════════════════════════════════════════════════════

export const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
};

// ══════════════════════════════════════════════════════════
//  توابع کمکی برای UI
// ══════════════════════════════════════════════════════════

export const getRoomTypeColor = (type: RoomType): string => {
  const colors: Record<RoomType, string> = {
    classroom: '#059669',
    exhibition: '#d97706',
    seminar: '#7c3aed',
    meeting: '#0891b2',
    interview: '#dc2626',
  };
  return colors[type] || '#7c3aed';
};

export const getClassModeIcon = (mode: ClassMode): string => {
  const icons: Record<ClassMode, string> = {
    lecture: '🎤',
    discussion: '💬',
    qa: '❓',
    exam: '📝',
    focus: '🎯',
    silent: '🤫',
  };
  return icons[mode] || '🎤';
};

export const getScoreColor = (score: number): string => {
  if (score >= 1000) return '#00ff88';
  if (score >= 500) return '#d4af37';
  if (score >= 100) return '#60a5fa';
  return '#94a3b8';
};

export const getScoreBadge = (score: number): { label: string; color: string } => {
  if (score >= 2000) return { label: '🏆 استاد', color: '#00ff88' };
  if (score >= 1000) return { label: '🥇 پیشرفته', color: '#d4af37' };
  if (score >= 500) return { label: '🥈 متوسط', color: '#60a5fa' };
  if (score >= 100) return { label: '🥉 مبتدی', color: '#a78bfa' };
  return { label: '🌱 تازه‌کار', color: '#94a3b8' };
};

// ══════════════════════════════════════════════════════════
//  توابع آمار
// ══════════════════════════════════════════════════════════

export const calculateAttendanceRate = (totalClasses: number, attendedClasses: number): number => {
  if (totalClasses === 0) return 0;
  return Math.round((attendedClasses / totalClasses) * 100);
};

export const calculateAverageScore = (scores: number[]): number => {
  if (scores.length === 0) return 0;
  const sum = scores.reduce((a, b) => a + b, 0);
  return Math.round(sum / scores.length);
};

export const getTopParticipants = <T extends { score: number }>(participants: T[], limit: number = 10): T[] => {
  return [...participants].sort((a, b) => b.score - a.score).slice(0, limit);
};

// ══════════════════════════════════════════════════════════
//  توابع تشخیص پلتفرم
// ══════════════════════════════════════════════════════════

export const isWeb = (): boolean => {
  return typeof document !== 'undefined' && typeof window !== 'undefined';
};

export const isElectron = (): boolean => {
  return isWeb() && typeof (window as any).electronAPI !== 'undefined';
};

export const isMobile = (): boolean => {
  if (!isWeb()) return true;
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
};

// ══════════════════════════════════════════════════════════
//  توابع اعلان
// ══════════════════════════════════════════════════════════

export const playNotificationSound = (type: 'message' | 'hand_raise' | 'join' | 'leave' = 'message'): void => {
  if (!isWeb()) return;
  try {
    const audio = new Audio();
    // فرکانس‌های مختلف برای اعلان‌های مختلف
    const frequencies: Record<string, number> = {
      message: 440,
      hand_raise: 660,
      join: 523,
      leave: 330,
    };
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();
    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);
    oscillator.frequency.value = frequencies[type];
    oscillator.type = 'sine';
    gainNode.gain.setValueAtTime(0.1, ctx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.2);
    oscillator.start(ctx.currentTime);
    oscillator.stop(ctx.currentTime + 0.2);
  } catch (e) {
    console.log('[Audio] play error:', e);
  }
};

export const vibrate = (pattern: number | number[] = 100): void => {
  if (!isWeb()) return;
  if (navigator.vibrate) {
    navigator.vibrate(pattern);
  }
};

// ══════════════════════════════════════════════════════════
//  توابع دانلود
// ══════════════════════════════════════════════════════════

export const downloadBase64File = (base64: string, fileName: string): void => {
  if (!isWeb()) return;
  const a = document.createElement('a');
  a.href = base64;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
};

export const shareFile = async (base64: string, fileName: string, title: string): Promise<boolean> => {
  if (!isWeb()) return false;
  try {
    if (navigator.share && navigator.canShare) {
      const response = await fetch(base64);
      const blob = await response.blob();
      const file = new File([blob], fileName, { type: blob.type });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title, text: title });
        return true;
      }
    }
    // Fallback: دانلود
    downloadBase64File(base64, fileName);
    return true;
  } catch (e) {
    console.log('[Share] error:', e);
    return false;
  }
};