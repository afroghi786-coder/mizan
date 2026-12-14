// ══════════════════════════════════════════════════════════
//  تایپ‌ها و ثابت‌های سالن کنفرانس میزان
// ══════════════════════════════════════════════════════════

export type RoomType = 'classroom' | 'exhibition' | 'seminar' | 'meeting' | 'interview';
export type UserRole = 'teacher' | 'student' | 'viewer' | 'admin' | 'owner';
export type MessageType = 'text' | 'system' | 'file' | 'raise_hand' | 'poll';
export type ClassMode = 'lecture' | 'discussion' | 'qa' | 'exam' | 'focus' | 'silent';
export type FileType = 'pdf' | 'image' | 'video' | 'document' | 'presentation' | 'audio';

export interface UserProfile {
  userId: string;
  name: string;
  email: string;
  role: UserRole;
  avatar?: string;
  bio?: string;
  createdAt: number;
  lastLogin: number;
}

export interface Room {
  id: string;
  name: string;
  description?: string;
  type: RoomType;
  ownerId: string;
  ownerName: string;
  createdAt: number;
  isActive: boolean;
  maxParticipants: number;
  currentParticipants: number;
  admins: string[];
  settings: RoomSettings;
  livekitRoomName?: string;
}

export interface RoomSettings {
  allowRecording: boolean;
  allowPrivateChat: boolean;
  allowRaiseHand: boolean;
  allowFileSharing: boolean;
  requireApproval: boolean;
  autoMuteParticipants: boolean;
  classMode: ClassMode;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
  type: MessageType;
  fileData?: MaterialFile;
  reactions?: Record<string, string[]>;
  isRead?: boolean;
}

export interface MaterialFile {
  id: string;
  name: string;
  type: FileType;
  size: number;
  data: string; // Base64
  category: string;
  description: string;
  uploadedAt: number;
  uploadedBy: string;
  uploadedByName: string;
}

export interface HandRaise {
  id: string;
  roomId: string;
  userId: string;
  userName: string;
  userScore: number;
  question?: string;
  raisedAt: number;
  status: 'pending' | 'approved' | 'rejected' | 'answered';
}

export interface Participant {
  id: string;
  name: string;
  role: UserRole;
  joinedAt: number;
  isMuted: boolean;
  isVideoOn: boolean;
  isOnStage: boolean;
  score: number;
  lastActive: number;
}

export interface AttendanceRecord {
  userId: string;
  userName: string;
  roomId: string;
  joinTime: number;
  leaveTime?: number;
  duration: number;
  status: 'present' | 'late' | 'absent';
}

export interface QuizQuestion {
  id: string;
  text: string;
  options: string[];
  correctIndex: number;
  points: number;
}

export interface Quiz {
  id: string;
  roomId: string;
  title: string;
  questions: QuizQuestion[];
  startTime: number;
  endTime?: number;
  isActive: boolean;
  responses: Record<string, number[]>; // userId -> answers
}

export interface UserScore {
  userId: string;
  userName: string;
  totalScore: number;
  questionsAsked: number;
  correctAnswers: number;
  filesShared: number;
  attendanceRate: number;
  badges: string[];
  lastUpdated: number;
}

export const ROOM_TYPE_CONFIG: Record<RoomType, { name: string; icon: string; description: string }> = {
  classroom: { name: '📚 کلاس درس', icon: '📚', description: 'محیط آموزشی با تخته سفید و مواد درسی' },
  exhibition: { name: '🏪 نمایشگاه', icon: '🏪', description: 'نمایش محصولات و خدمات' },
  seminar: { name: '🎤 سمینار', icon: '🎤', description: 'ارائه تخصصی با پرسش و پاسخ' },
  meeting: { name: '💼 جلسه کاری', icon: '💼', description: 'جلسه تیمی با تعامل همه اعضا' },
  interview: { name: '🎙️ مصاحبه', icon: '🎙️', description: 'مصاحبه دوطرفه با تماشاچیان' },
};

export const CLASS_MODE_CONFIG: Record<ClassMode, { name: string; icon: string; description: string }> = {
  lecture: { name: 'سخنرانی', icon: '🎤', description: 'فقط استاد صحبت می‌کند' },
  discussion: { name: 'بحث آزاد', icon: '💬', description: 'همه می‌توانند صحبت کنند' },
  qa: { name: 'پرسش و پاسخ', icon: '❓', description: 'با اجازه استاد' },
  exam: { name: 'امتحان', icon: '📝', description: 'حالت تمرکز کامل' },
  focus: { name: 'حالت تمرکز', icon: '🎯', description: 'بدون حواس‌پرتی' },
  silent: { name: 'اتاق سکوت', icon: '🤫', description: 'مطالعه گروهی' },
};

export const BADGES = [
  { id: 'best_question', name: 'بهترین سوال', icon: '🥇', requirement: '۱۰ سوال پرسیده' },
  { id: 'top_student', name: 'شاگرد برتر', icon: '🏆', requirement: 'امتیاز بالای ۱۰۰۰' },
  { id: 'active_participant', name: 'شرکت‌کننده فعال', icon: '⭐', requirement: '۲۰ مشارکت' },
  { id: 'perfect_attendance', name: 'حضور کامل', icon: '🎖️', requirement: '۱۰۰٪ حضور' },
  { id: 'helpful', name: 'یاری‌رسان', icon: '🤝', requirement: '۵ پاسخ درست به دیگران' },
];

export const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB
export const MAX_ROOMS_PER_USER = 50;
export const MAX_PARTICIPANTS_ON_STAGE = 100;
export const MAX_CHAT_HISTORY = 500;
export const MAX_MATERIALS_PER_ROOM = 100;