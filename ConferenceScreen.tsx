import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { View, Text, TouchableOpacity, ScrollView, TextInput, StyleSheet, Platform, Alert, ActivityIndicator } from 'react-native';
import { unstable_createElement } from 'react-native-web';

// ایمپورت از فایل‌های کمکی
import type {
  UserProfile, Room, ChatMessage, MaterialFile, HandRaise,
  RoomType, ClassMode, Participant, UserScore
} from './lib.conference.types';
import {
  ROOM_TYPE_CONFIG, CLASS_MODE_CONFIG, BADGES,
  MAX_FILE_SIZE, MAX_ROOMS_PER_USER
} from './lib.conference.types';
import {
  Storage, StorageKeys, ProfileStorage, RoomStorage, ChatStorage,
  MaterialStorage, HandRaiseStorage, ScoreStorage, AttendanceStorage,
  RecentRoomsStorage, FavoritesStorage
} from './lib.conference.storage';
import {
  formatFileSize, formatTime, detectFileType, getFileIcon,
  validateFile, validateRoomName, generateId, fileToBase64,
  getRoomTypeColor, getScoreBadge, isWeb, playNotificationSound,
  downloadBase64File
} from './lib.conference.utils';
import { Room as LiveKitRoom, RoomEvent, Track } from 'livekit-client';

// ══════════════════════════════════════════════════════════
//  کامپوننت ویدیو برای وب
// ══════════════════════════════════════════════════════════
const WebVideo = React.forwardRef<any, any>((props, ref) => {
  if (Platform.OS !== 'web') return null;
  return unstable_createElement('video', { ...props, ref });
});

// ══════════════════════════════════════════════════════════
//  کامپوننت اصلی
// ══════════════════════════════════════════════════════════
interface ConferenceScreenProps {
  onExitFullScreen?: () => void;
}

export default function ConferenceScreen({ onExitFullScreen }: ConferenceScreenProps) {
  const [selectedRoomType, setSelectedRoomType] = useState<RoomType>('classroom');
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeRoom, setActiveRoom] = useState<Room | null>(null);
  const [favorites, setFavorites] = useState<string[]>([]);

  useEffect(() => {
    const loadInitialData = async () => {
      try {
        let savedProfile = await ProfileStorage.get();
        if (!savedProfile) {
          savedProfile = {
            userId: generateId('user'),
            name: 'کاربر میزان',
            email: '',
            role: 'student',
            createdAt: Date.now(),
            lastLogin: Date.now(),
          };
          await ProfileStorage.set(savedProfile);
        } else {
          await ProfileStorage.update({ lastLogin: Date.now() });
          savedProfile.lastLogin = Date.now();
        }
        setProfile(savedProfile);

        const savedRooms = await RoomStorage.getAll();
        setRooms(savedRooms);

        const savedFavorites = await FavoritesStorage.get();
        setFavorites(savedFavorites);
      } catch (e) {
        console.log('[Conference] load error:', e);
      } finally {
        setLoading(false);
      }
    };
    loadInitialData();
  }, []);

  const createRoom = useCallback(async (name: string, type: RoomType, description?: string) => {
    if (!profile) return;
    const validation = validateRoomName(name);
    if (!validation.valid) {
      if (Platform.OS === 'web') window.alert(validation.error);
      else Alert.alert('خطا', validation.error!);
      return;
    }

    const allRooms = await RoomStorage.getAll();
    if (allRooms.length >= MAX_ROOMS_PER_USER) {
      if (Platform.OS === 'web') window.alert(`حداکثر ${MAX_ROOMS_PER_USER} اتاق می‌توانید بسازید`);
      else Alert.alert('خطا', `حداکثر ${MAX_ROOMS_PER_USER} اتاق می‌توانید بسازید`);
      return;
    }

    const newRoom: Room = {
      id: generateId('room'),
      name,
      description,
      type,
      ownerId: profile.userId,
      ownerName: profile.name,
      createdAt: Date.now(),
      isActive: true,
      maxParticipants: 100,
      currentParticipants: 1,
      admins: [profile.userId],
      settings: {
        allowRecording: true,
        allowPrivateChat: true,
        allowRaiseHand: true,
        allowFileSharing: true,
        requireApproval: false,
        autoMuteParticipants: false,
        classMode: 'lecture',
      },
    };

    await RoomStorage.create(newRoom);
    setRooms([newRoom, ...allRooms]);
    return newRoom;
  }, [profile]);

  const joinRoom = useCallback(async (room: Room) => {
    setActiveRoom(room);
    await RecentRoomsStorage.add(room.id);
  }, []);

  const leaveRoom = useCallback(() => {
    setActiveRoom(null);
  }, []);

  const deleteRoom = useCallback(async (roomId: string) => {
    if (Platform.OS === 'web') {
      if (!window.confirm('آیا از حذف این اتاق مطمئن هستید؟')) return;
    } else {
      return new Promise<void>((resolve) => {
        Alert.alert('حذف اتاق', 'آیا مطمئن هستید؟', [
          { text: 'انصراف', style: 'cancel', onPress: () => resolve() },
          { text: 'حذف', style: 'destructive', onPress: async () => {
            await RoomStorage.delete(roomId);
            const updated = await RoomStorage.getAll();
            setRooms(updated);
            resolve();
          }},
        ]);
      });
    }
    await RoomStorage.delete(roomId);
    const updated = await RoomStorage.getAll();
    setRooms(updated);
  }, []);

  const toggleFavorite = useCallback(async (roomId: string) => {
    const isFav = await FavoritesStorage.toggle(roomId);
    const updated = await FavoritesStorage.get();
    setFavorites(updated);
  }, []);

  const refreshRooms = useCallback(async () => {
    const updated = await RoomStorage.getAll();
    setRooms(updated);
  }, []);

  if (loading) {
    return (
      <View style={s.loadingContainer}>
        <ActivityIndicator size="large" color="#7c3aed" />
        <Text style={s.loadingTxt}>در حال بارگذاری سالن کنفرانس...</Text>
      </View>
    );
  }

  if (activeRoom) {
    return (
      <ActiveRoomView
        room={activeRoom}
        profile={profile!}
        onLeave={leaveRoom}
        onRoomUpdate={(updated) => {
          setActiveRoom(updated);
          refreshRooms();
        }}
      />
    );
  }

  return (
    <View style={s.fullScreenContainer}>
      <View style={s.header}>
        <View style={s.headerLeft}>
          {onExitFullScreen && (
            <TouchableOpacity style={s.backBtn} onPress={onExitFullScreen}>
              <Text style={s.backBtnTxt}>← بازگشت</Text>
            </TouchableOpacity>
          )}
          <View style={{ flex: 1 }}>
            <Text style={s.title}>🏛️ سالن کنفرانس میزان</Text>
            <Text style={s.subtitle}>
              خوش آمدید، {profile?.name} • {rooms.length} اتاق فعال
            </Text>
          </View>
          <TouchableOpacity style={s.refreshBtn} onPress={refreshRooms}>
            <Text style={s.refreshBtnTxt}>🔄</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView style={s.page} contentContainerStyle={{ padding: 14, paddingBottom: 100 }}>
        <View style={s.card}>
          <Text style={s.h2}>🎭 انتخاب نوع رویداد</Text>
          <View style={s.roomTypeGrid}>
            {(Object.keys(ROOM_TYPE_CONFIG) as RoomType[]).map((type) => (
              <TouchableOpacity
                key={type}
                style={[s.roomTypeCard, selectedRoomType === type && s.roomTypeCardActive]}
                onPress={() => setSelectedRoomType(type)}
              >
                <Text style={s.roomTypeIcon}>{ROOM_TYPE_CONFIG[type].icon}</Text>
                <Text style={s.roomTypeName}>{ROOM_TYPE_CONFIG[type].name}</Text>
                <Text style={s.roomTypeDesc} numberOfLines={2}>
                  {ROOM_TYPE_CONFIG[type].description}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {selectedRoomType === 'classroom' && (
          <ClassroomView
            rooms={rooms.filter(r => r.type === 'classroom')}
            favorites={favorites}
            profile={profile!}
            onCreateRoom={(name: string, desc: string) => createRoom(name, 'classroom', desc)}
            onJoinRoom={joinRoom}
            onDeleteRoom={deleteRoom}
            onToggleFavorite={toggleFavorite}
          />
        )}
        {selectedRoomType === 'seminar' && (
          <SeminarView
            rooms={rooms.filter(r => r.type === 'seminar')}
            favorites={favorites}
            profile={profile!}
            onCreateRoom={(name: string, desc: string) => createRoom(name, 'seminar', desc)}
            onJoinRoom={joinRoom}
            onDeleteRoom={deleteRoom}
            onToggleFavorite={toggleFavorite}
          />
        )}
        {selectedRoomType === 'meeting' && (
          <MeetingView
            rooms={rooms.filter(r => r.type === 'meeting')}
            favorites={favorites}
            profile={profile!}
            onCreateRoom={(name: string, desc: string) => createRoom(name, 'meeting', desc)}
            onJoinRoom={joinRoom}
            onDeleteRoom={deleteRoom}
            onToggleFavorite={toggleFavorite}
          />
        )}
        {selectedRoomType === 'exhibition' && <ExhibitionView />}
        {selectedRoomType === 'interview' && <InterviewView />}

        <UserStatsCard profile={profile!} />

        <View style={s.infoBox}>
          <Text style={s.infoTxt}>
            💡 هر کاربر می‌تواند اتاق خود را بسازد و دیگران را دعوت کند.
            {'\n'}📊 تا ۱۰۰ نفر روی صحنه + هزاران تماشاچی
            {'\n'}📁 آپلود فایل از کامپیوتر (PDF، PPT، تصویر، ویدیو)
            {'\n'}🎤 سیستم دست بلند کردن و کنترل استاد
            {'\n'}🏆 سیستم امتیازدهی و مدال‌ها
            {'\n'}📱 تمام داده‌ها در دستگاه شما ذخیره می‌شود
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

// ══════════════════════════════════════════════════════════
//  نمای اتاق فعال
// ══════════════════════════════════════════════════════════
function ActiveRoomView({ room, profile, onLeave, onRoomUpdate }: {
  room: Room;
  profile: UserProfile;
  onLeave: () => void;
  onRoomUpdate: (room: Room) => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [materials, setMaterials] = useState<MaterialFile[]>([]);
  const [handRaises, setHandRaises] = useState<HandRaise[]>([]);
  const [showMaterials, setShowMaterials] = useState(false);
  const [showHandRaises, setShowHandRaises] = useState(false);
  const [selectedFile, setSelectedFile] = useState<MaterialFile | null>(null);
  const [classMode, setClassMode] = useState<ClassMode>(room.settings.classMode);
  const [myScore, setMyScore] = useState<UserScore | null>(null);
  const [isMyHandRaised, setIsMyHandRaised] = useState(false);
  // ══════════════════════════════════════════════════════════
  //  متغیرهای LiveKit (Crash-Proof)
  // ══════════════════════════════════════════════════════════
  const [livekitRoom, setLivekitRoom] = useState<LiveKitRoom | null>(null);
  const [remoteParticipants, setRemoteParticipants] = useState<Map<string, any>>(new Map());
  const [isConnected, setIsConnected] = useState(false);
  const [showLivekitSettings, setShowLivekitSettings] = useState(false);
  const [lkUrl, setLkUrl] = useState(() => {
    try { return typeof localStorage !== 'undefined' ? localStorage.getItem('mizan_lk_url') || '' : ''; } catch { return ''; }
  });
  const [lkTeacherToken, setLkTeacherToken] = useState(() => {
    try { return typeof localStorage !== 'undefined' ? localStorage.getItem('mizan_lk_teacher') || '' : ''; } catch { return ''; }
  });
  const [lkStudentToken, setLkStudentToken] = useState(() => {
    try { return typeof localStorage !== 'undefined' ? localStorage.getItem('mizan_lk_student') || '' : ''; } catch { return ''; }
  });

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [isMuted, setIsMuted] = useState(true);
  const [isVideoOff, setIsVideoOff] = useState(true);

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const screenVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const loadData = async () => {
      const [savedMessages, savedMaterials, savedHandRaises, savedScore] = await Promise.all([
        ChatStorage.getMessages(room.id),
        MaterialStorage.getMaterials(room.id),
        HandRaiseStorage.getHandRaises(room.id),
        ScoreStorage.getScore(profile.userId),
      ]);
      setMessages(savedMessages);
      setMaterials(savedMaterials);
      setHandRaises(savedHandRaises);
      setMyScore(savedScore);

      const myHand = savedHandRaises.find(h => h.userId === profile.userId && h.status === 'pending');
      setIsMyHandRaised(!!myHand);
    };
    loadData();
  }, [room.id, profile.userId]);

  const startMedia = useCallback(async () => {
    try {
      const stream = await (navigator as any).mediaDevices.getUserMedia({ video: true, audio: true });
      setLocalStream(stream);
      setIsVideoOff(false);
      setIsMuted(false);
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
    } catch (e: any) {
      Alert.alert('خطا', 'دسترسی به دوربین/میکروفون ممکن نیست: ' + e.message);
    }
  }, []);

  const stopMedia = useCallback(() => {
    if (localStream) {
      localStream.getTracks().forEach(t => t.stop());
      setLocalStream(null);
      setIsVideoOff(true);
      setIsMuted(true);
    }
  }, [localStream]);

  const toggleMute = useCallback(() => {
    if (localStream) {
      const audioTrack = localStream.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.enabled = !audioTrack.enabled;
        setIsMuted(!audioTrack.enabled);
      }
    }
  }, [localStream]);

  const toggleVideo = useCallback(() => {
    if (localStream) {
      const videoTrack = localStream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.enabled = !videoTrack.enabled;
        setIsVideoOff(!videoTrack.enabled);
      }
    }
  }, [localStream]);

  const startScreenShare = useCallback(async () => {
    try {
      const stream = await (navigator as any).mediaDevices.getDisplayMedia({ video: true, audio: true });
      setScreenStream(stream);
      if (screenVideoRef.current) screenVideoRef.current.srcObject = stream;
      stream.getVideoTracks()[0].onended = () => setScreenStream(null);
    } catch (e: any) {
      Alert.alert('خطا', 'اشتراک‌گذاری صفحه ممکن نیست: ' + e.message);
    }
  }, []);

  const stopScreenShare = useCallback(() => {
    if (screenStream) {
      screenStream.getTracks().forEach(t => t.stop());
      setScreenStream(null);
    }
  }, [screenStream]);

  // ══════════════════════════════════════════════════════════
  //  توابع اتصال LiveKit
  // ══════════════════════════════════════════════════════════
  const connectToLiveKit = useCallback(async () => {
    if (!lkUrl || (!lkTeacherToken && !lkStudentToken)) {
      Alert.alert('خطا', 'لطفاً ابتدا URL و Token را در تنظیمات وارد کنید.');
      return;
    }

    try {
      const isTeacher = room.ownerId === profile.userId;
      let tokenToUse = (room.ownerId === profile.userId) ? lkTeacherToken : lkStudentToken;
    // منطق fallback: اگر توکن اصلی خالی بود، از توکن دیگر استفاده کن
    if (!tokenToUse) {
        tokenToUse = (room.ownerId === profile.userId) ? lkStudentToken : lkTeacherToken;
    }

      const newRoom = new LiveKitRoom({
        adaptiveStream: true,
        dynacast: true,
      });

      newRoom.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
        if (track.kind === Track.Kind.Video || track.kind === Track.Kind.Audio) {
          setRemoteParticipants(prev => {
            const next = new Map(prev);
            const p = next.get(participant.identity) || { identity: participant.identity, name: participant.name || participant.identity, tracks: [] };
            p.tracks.push(track);
            next.set(participant.identity, p);
            return next;
          });
        }
      });

      newRoom.on(RoomEvent.TrackUnsubscribed, (track, publication, participant) => {
        setRemoteParticipants(prev => {
          const next = new Map(prev);
          const p = next.get(participant.identity);
          if (p) {
            p.tracks = p.tracks.filter((t) => t !== track);
            if (p.tracks.length === 0) next.delete(participant.identity);
            else next.set(participant.identity, p);
          }
          return next;
        });
      });

      
    console.log('🔑 [DEBUG] URL:', lkUrl);
    console.log('🔑 [DEBUG] توکن استاد در حافظه هست؟', !!lkTeacherToken);
    console.log('🔑 [DEBUG] توکن شاگرد در حافظه هست؟', !!lkStudentToken);
    console.log('🔑 [DEBUG] نقش تشخیص داده شده:', (room.ownerId === profile.userId) ? 'استاد' : 'شاگرد');
    console.log('🔑 [DEBUG] توکن نهایی ارسالی به سرور:', tokenToUse ? tokenToUse.substring(0, 40) + '...' : '❌ خالی (NULL/Undefined)');
    
    await newRoom.connect(lkUrl, tokenToUse);


      if (localStream) {
        await newRoom.localParticipant.setCameraEnabled(!isVideoOff);
        await newRoom.localParticipant.setMicrophoneEnabled(!isMuted);
      }

      setLivekitRoom(newRoom);
      setIsConnected(true);
      Alert.alert('موفق', '✅ به سالن کنفرانس متصل شدید');
    } catch (e) {
      console.error('LiveKit Connection Error:', e);
      Alert.alert('خطای اتصال', 'لطفاً URL و Token را بررسی کنید.\n' + e.message);
    }
  }, [lkUrl, lkTeacherToken, lkStudentToken, room.ownerId, profile.userId, localStream, isVideoOff, isMuted]);

  const disconnectFromLiveKit = useCallback(async () => {
    if (livekitRoom) {
      await livekitRoom.disconnect();
      setLivekitRoom(null);
      setIsConnected(false);
      setRemoteParticipants(new Map());
    }
  }, [livekitRoom]);

  useEffect(() => {
    return () => {
      if (localStream) localStream.getTracks().forEach(t => t.stop());
      if (screenStream) screenStream.getTracks().forEach(t => t.stop());
    };
  }, [localStream, screenStream]);

  const sendMessage = useCallback(async () => {
    if (!newMessage.trim()) return;
    const msg: ChatMessage = {
      id: generateId('msg'),
      roomId: room.id,
      senderId: profile.userId,
      senderName: profile.name,
      text: newMessage,
      timestamp: Date.now(),
      type: 'text',
    };
    await ChatStorage.addMessage(room.id, msg);
    setMessages(prev => [...prev, msg]);
    setNewMessage('');
    playNotificationSound('message');
  }, [newMessage, room.id, profile]);

  const raiseHand = useCallback(async () => {
    if (isMyHandRaised) {
      const myHand = handRaises.find(h => h.userId === profile.userId && h.status === 'pending');
      if (myHand) {
        await HandRaiseStorage.updateStatus(room.id, myHand.id, 'rejected');
        setHandRaises(prev => prev.filter(h => h.id !== myHand.id));
        setIsMyHandRaised(false);
      }
      return;
    }
    const handRaise: HandRaise = {
      id: generateId('hand'),
      roomId: room.id,
      userId: profile.userId,
      userName: profile.name,
      userScore: myScore?.totalScore || 0,
      raisedAt: Date.now(),
      status: 'pending',
    };
    await HandRaiseStorage.addHandRaise(room.id, handRaise);
    setHandRaises(prev => [...prev, handRaise]);
    setIsMyHandRaised(true);
    playNotificationSound('hand_raise');
  }, [isMyHandRaised, handRaises, profile, room.id, myScore]);

  const approveHandRaise = useCallback(async (handRaiseId: string) => {
    await HandRaiseStorage.updateStatus(room.id, handRaiseId, 'approved');
    setHandRaises(prev => prev.map(h => h.id === handRaiseId ? { ...h, status: 'approved' } : h));
    playNotificationSound('join');
  }, [handRaises, room.id]);

  const rejectHandRaise = useCallback(async (handRaiseId: string) => {
    await HandRaiseStorage.updateStatus(room.id, handRaiseId, 'rejected');
    setHandRaises(prev => prev.filter(h => h.id !== handRaiseId));
  }, [handRaises, room.id]);

  const changeClassMode = useCallback(async (mode: ClassMode) => {
    setClassMode(mode);
    const updated = { ...room, settings: { ...room.settings, classMode: mode } };
    await RoomStorage.update(room.id, { settings: updated.settings });
    onRoomUpdate(updated);
  }, [room, onRoomUpdate]);

  return (
    <View style={s.fullScreenContainer}>
      <View style={s.roomHeader}>
        <TouchableOpacity style={s.backBtn} onPress={onLeave}>
          <Text style={s.backBtnTxt}>← خروج</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.roomTitle}>{room.name}</Text>
          <Text style={s.roomSubtitle}>
            میزبان: {room.ownerName} • {CLASS_MODE_CONFIG[classMode].icon} {CLASS_MODE_CONFIG[classMode].name}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <TouchableOpacity style={[s.headerBtn, { backgroundColor: '#059669' }]} onPress={() => setShowMaterials(!showMaterials)}>
            <Text style={s.headerBtnTxt}>📁 {materials.length}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.headerBtn, { backgroundColor: '#d97706' }]} onPress={() => setShowHandRaises(!showHandRaises)}>
            <Text style={s.headerBtnTxt}>✋ {handRaises.filter(h => h.status === 'pending').length}</Text>
          </TouchableOpacity>
          {/* دکمه‌های LiveKit */}
          {room.ownerId === profile.userId && (
            <TouchableOpacity style={[s.headerBtn, { backgroundColor: '#0891b2' }]} onPress={() => setShowLivekitSettings(true)}>
              <Text style={s.headerBtnTxt}>⚙️ تنظیمات</Text>
            </TouchableOpacity>
          )}
          
          {!isConnected ? (
            <TouchableOpacity style={[s.headerBtn, { backgroundColor: '#059669' }]} onPress={connectToLiveKit}>
              <Text style={s.headerBtnTxt}>🔗 اتصال</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={[s.headerBtn, { backgroundColor: '#dc2626' }]} onPress={disconnectFromLiveKit}>
              <Text style={s.headerBtnTxt}>❌ قطع</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {room.ownerId === profile.userId && (
        <View style={s.classModeBar}>
          <Text style={s.classModeLabel}>🎛️ حالت کلاس:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {(Object.keys(CLASS_MODE_CONFIG) as ClassMode[]).map((mode) => (
              <TouchableOpacity
                key={mode}
                style={[s.classModeBtn, classMode === mode && s.classModeBtnActive]}
                onPress={() => changeClassMode(mode)}
              >
                <Text style={s.classModeBtnTxt}>
                  {CLASS_MODE_CONFIG[mode].icon} {CLASS_MODE_CONFIG[mode].name}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {showMaterials ? (
        <MaterialsManager
          materials={materials}
          roomId={room.id}
          isOwner={room.ownerId === profile.userId}
          onAdd={async (file) => {
            await MaterialStorage.addMaterial(room.id, file);
            setMaterials(prev => [file, ...prev]);
          }}
          onDelete={async (fileId) => {
            await MaterialStorage.deleteMaterial(room.id, fileId);
            setMaterials(prev => prev.filter(m => m.id !== fileId));
          }}
          onSendToChat={async (file) => {
            const msg: ChatMessage = {
              id: generateId('msg'),
              roomId: room.id,
              senderId: profile.userId,
              senderName: profile.name,
              text: `📁 فایل: ${file.name}`,
              timestamp: Date.now(),
              type: 'file',
              fileData: file,
            };
            await ChatStorage.addMessage(room.id, msg);
            setMessages(prev => [...prev, msg]);
          }}
          onView={setSelectedFile}
          onBack={() => setShowMaterials(false)}
        />
      ) : showHandRaises ? (
        <HandRaisesManager
          handRaises={handRaises.filter(h => h.status === 'pending')}
          isOwner={room.ownerId === profile.userId}
          onApprove={approveHandRaise}
          onReject={rejectHandRaise}
          onBack={() => setShowHandRaises(false)}
        />
      ) : (
        <View style={s.roomContent}>
          <View style={s.mediaContainer}>
            <View style={s.localVideoBox}>
              <Text style={s.videoLabel}>🎥 تصویر شما {isVideoOff ? '(خاموش)' : ''}</Text>
              <WebVideo ref={localVideoRef} autoPlay muted playsInline style={s.video as any} />
              {isVideoOff && (
                <View style={s.videoPlaceholder}>
                  <Text style={s.videoPlaceholderTxt}>📷 دوربین خاموش است</Text>
                  <TouchableOpacity style={s.startMediaBtn} onPress={startMedia}>
                    <Text style={s.startMediaBtnTxt}>روشن کردن دوربین</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {/* نمایش ویدیوهای شرکت‌کنندگان دیگر */}
            {Array.from(remoteParticipants.values()).map((participant, idx) => (
              <View key={participant.identity} style={s.localVideoBox}>
                <Text style={s.videoLabel}>👤 {participant.name}</Text>
                {participant.tracks.map((track, tIdx) => {
                  if (track.kind === 'video') {
                    return (
                      <WebVideo
                        key={tIdx}
                        ref={(el) => {
                          if (el && track) {
                            el.srcObject = new MediaStream([track.mediaStreamTrack]);
                            el.play().catch(() => {});
                          }
                        }}
                        autoPlay
                        playsInline
                        style={s.video as any}
                      />
                    );
                  }
                  return null;
                })}
              </View>
            ))}

            {screenStream && (
              <View style={s.screenShareBox}>
                <Text style={s.videoLabel}>🖥️ در حال اشتراک‌گذاری صفحه</Text>
                <WebVideo ref={screenVideoRef} autoPlay playsInline style={s.screenVideo as any} />
              </View>
            )}
          </View>

          <View style={s.mediaControls}>
            <TouchableOpacity style={[s.mediaBtn, isMuted && s.mediaBtnDanger]} onPress={toggleMute}>
              <Text style={s.mediaBtnTxt}>{isMuted ? '🔇 میکروفون خاموش' : '🎙️ میکروفون روشن'}</Text>
            </TouchableOpacity>
            
            <TouchableOpacity style={[s.mediaBtn, isVideoOff && s.mediaBtnDanger]} onPress={isVideoOff ? startMedia : toggleVideo}>
              <Text style={s.mediaBtnTxt}>{isVideoOff ? '📷 روشن کردن دوربین' : '📷 خاموش کردن دوربین'}</Text>
            </TouchableOpacity>
            
            {screenStream ? (
              <TouchableOpacity style={[s.mediaBtn, s.mediaBtnDanger]} onPress={stopScreenShare}>
                <Text style={s.mediaBtnTxt}>⏹️ توقف اشتراک صفحه</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={[s.mediaBtn, s.mediaBtnPrimary]} onPress={startScreenShare}>
                <Text style={s.mediaBtnTxt}>🖥️ اشتراک‌گذاری صفحه</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={s.chatArea}>
            <Text style={s.chatTitle}>💬 چت عمومی ({messages.length})</Text>
            <ScrollView style={s.chatMessages}>
              {messages.length === 0 ? (
                <Text style={s.emptyChat}>هنوز پیامی ارسال نشده</Text>
              ) : (
                messages.map((msg) => (
                  <View key={msg.id} style={s.chatMessage}>
                    <View style={s.chatMessageHeader}>
                      <Text style={s.chatSender}>{msg.senderName}</Text>
                      <Text style={s.chatTime}>{formatTime(msg.timestamp)}</Text>
                    </View>
                    <Text style={s.chatText}>{msg.text}</Text>
                    {msg.type === 'file' && msg.fileData && (
                      <TouchableOpacity style={s.fileLink} onPress={() => setSelectedFile(msg.fileData!)}>
                        <Text style={s.fileLinkTxt}>
                          {getFileIcon(msg.fileData.type)} مشاهده فایل: {msg.fileData.name}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ))
              )}
            </ScrollView>
            <View style={s.chatInputRow}>
              <TextInput
                style={s.chatInput}
                value={newMessage}
                onChangeText={setNewMessage}
                placeholder="پیام خود را بنویسید..."
                placeholderTextColor="#94a3b8"
                onSubmitEditing={sendMessage}
              />
              <TouchableOpacity style={s.sendBtn} onPress={sendMessage}>
                <Text style={s.sendBtnTxt}>ارسال</Text>
              </TouchableOpacity>
            </View>
          </View>

          <TouchableOpacity
            style={[s.raiseHandBtn, isMyHandRaised && s.raiseHandBtnActive]}
            onPress={raiseHand}
          >
            <Text style={s.raiseHandBtnTxt}>
              {isMyHandRaised ? '✋ دست شما بلند است (برای پایین آوردن کلیک کنید)' : '✋ درخواست صحبت'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      
      {/* مودال تنظیمات LiveKit */}
      {showLivekitSettings && (
        <View style={s.fileViewerOverlay}>
          <View style={[s.fileViewerContent, { height: 'auto', maxHeight: '80%', padding: 0 }]}>
            <View style={s.fileViewerHeader}>
              <Text style={s.fileViewerTitle}>⚙️ تنظیمات اتصال LiveKit</Text>
              <TouchableOpacity style={s.closeBtn} onPress={() => setShowLivekitSettings(false)}>
                <Text style={s.closeBtnTxt}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={{ padding: 16 }}>
              <Text style={{ color: '#94a3b8', fontSize: 11, marginBottom: 4 }}>🌐 LiveKit URL</Text>
              <TextInput style={s.input} value={lkUrl} onChangeText={setLkUrl} placeholder="wss://..." autoCapitalize="none" />
              
              <Text style={{ color: '#94a3b8', fontSize: 11, marginBottom: 4, marginTop: 12 }}>🔑 Token استاد (اگر میزبان هستید)</Text>
              <TextInput style={[s.input, { minHeight: 60 }]} value={lkTeacherToken} onChangeText={setLkTeacherToken} placeholder="eyJhbGci..." multiline autoCapitalize="none" />
              
              <Text style={{ color: '#94a3b8', fontSize: 11, marginBottom: 4, marginTop: 12 }}>🔑 Token شاگرد (اختیاری)</Text>
              <TextInput style={[s.input, { minHeight: 60 }]} value={lkStudentToken} onChangeText={setLkStudentToken} placeholder="eyJhbGci..." multiline autoCapitalize="none" />

              <TouchableOpacity 
                style={[s.btn, { backgroundColor: '#059669', marginTop: 10 }]} 
                onPress={() => {
                  try {
                    localStorage.setItem('mizan_lk_url', lkUrl);
                    localStorage.setItem('mizan_lk_teacher', lkTeacherToken);
                    localStorage.setItem('mizan_lk_student', lkStudentToken);
                  } catch (e) { console.error('localStorage error:', e); }
                  setShowLivekitSettings(false);
                  Alert.alert('ذخیره شد', 'تنظیمات با موفقیت ذخیره شدند.');
                }}
              >
                <Text style={s.btnTxt}>💾 ذخیره تنظیمات</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      )}

      {selectedFile && <FileViewer file={selectedFile} onClose={() => setSelectedFile(null)} />}
    </View>
  );
}

// ══════════════════════════════════════════════════════════
//  مدیریت مواد درسی
// ══════════════════════════════════════════════════════════
function MaterialsManager({ materials, roomId, isOwner, onAdd, onDelete, onSendToChat, onView, onBack }: any) {
  const [selectedCategory, setSelectedCategory] = useState('همه');
  const categories = ['همه', 'فصل ۱', 'فصل ۲', 'فصل ۳', 'تمرین', 'امتحان', 'سایر'];

  const filteredMaterials = selectedCategory === 'همه'
    ? materials
    : materials.filter((m: MaterialFile) => m.category === selectedCategory);

  const handleFileSelect = async () => {
    if (Platform.OS !== 'web') {
      Alert.alert('خطا', 'آپلود فایل فقط در نسخه وب پشتیبانی می‌شود');
      return;
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pdf,.ppt,.pptx,.doc,.docx,.jpg,.jpeg,.png,.mp4,.webm,.mp3';

    input.onchange = async (e: any) => {
      const file = e.target.files[0];
      if (!file) return;

      const validation = validateFile(file);
      if (!validation.valid) {
        if (Platform.OS === 'web') window.alert(validation.error);
        else Alert.alert('خطا', validation.error!);
        return;
      }

      try {
        const base64 = await fileToBase64(file);
        const fileType = detectFileType(file.name, file.type);

        const newFile: MaterialFile = {
          id: generateId('file'),
          name: file.name,
          type: fileType,
          size: file.size,
          data: base64,
          category: 'فصل ۱',
          description: '',
          uploadedAt: Date.now(),
          uploadedBy: 'user',
          uploadedByName: 'میزبان',
        };

        await onAdd(newFile);
      } catch (e: any) {
        if (Platform.OS === 'web') window.alert('خطا در آپلود: ' + e.message);
        else Alert.alert('خطا', 'خطا در آپلود: ' + e.message);
      }
    };

    input.click();
  };

  return (
    <ScrollView style={s.materialsContainer}>
      <View style={s.materialsHeader}>
        <TouchableOpacity style={s.backBtn} onPress={onBack}>
          <Text style={s.backBtnTxt}>← بازگشت</Text>
        </TouchableOpacity>
        <Text style={s.materialsTitle}>📁 مواد درسی ({materials.length})</Text>
        {isOwner && (
          <TouchableOpacity style={s.uploadBtn} onPress={handleFileSelect}>
            <Text style={s.uploadBtnTxt}>➕ آپلود</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={s.categoryFilter}>
        <Text style={s.filterLabel}>دسته‌بندی:</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {categories.map(cat => (
            <TouchableOpacity
              key={cat}
              style={[s.categoryChip, selectedCategory === cat && s.categoryChipActive]}
              onPress={() => setSelectedCategory(cat)}
            >
              <Text style={[s.categoryChipTxt, selectedCategory === cat && s.categoryChipTxtActive]}>
                {cat}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {filteredMaterials.length === 0 ? (
        <View style={s.emptyMaterials}>
          <Text style={s.emptyIcon}>📂</Text>
          <Text style={s.emptyTxt}>هنوز فایلی آپلود نشده است</Text>
        </View>
      ) : (
        <View style={s.materialsGrid}>
          {filteredMaterials.map((file: MaterialFile) => (
            <View key={file.id} style={s.materialCard}>
              <Text style={s.materialIcon}>{getFileIcon(file.type)}</Text>
              <Text style={s.materialName} numberOfLines={2}>{file.name}</Text>
              <Text style={s.materialSize}>{formatFileSize(file.size)}</Text>
              <Text style={s.materialCategory}>{file.category}</Text>
              <View style={s.materialActions}>
                <TouchableOpacity style={[s.materialActionBtn, { backgroundColor: '#059669' }]} onPress={() => onView(file)}>
                  <Text style={s.materialActionTxt}>مشاهده</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.materialActionBtn, { backgroundColor: '#0891b2' }]} onPress={() => onSendToChat(file)}>
                  <Text style={s.materialActionTxt}>چت</Text>
                </TouchableOpacity>
                {isOwner && (
                  <TouchableOpacity
                    style={[s.materialActionBtn, { backgroundColor: '#dc2626' }]}
                    onPress={() => {
                      if (Platform.OS === 'web') {
                        if (window.confirm('حذف شود؟')) onDelete(file.id);
                      } else {
                        Alert.alert('حذف', 'آیا مطمئن هستید؟', [
                          { text: 'انصراف', style: 'cancel' },
                          { text: 'حذف', onPress: () => onDelete(file.id) }
                        ]);
                      }
                    }}
                  >
                    <Text style={s.materialActionTxt}>حذف</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

// ══════════════════════════════════════════════════════════
//  مدیریت دست بلند کردن
// ══════════════════════════════════════════════════════════
function HandRaisesManager({ handRaises, isOwner, onApprove, onReject, onBack }: any) {
  return (
    <ScrollView style={s.handRaisesContainer}>
      <View style={s.handRaisesHeader}>
        <TouchableOpacity style={s.backBtn} onPress={onBack}>
          <Text style={s.backBtnTxt}>← بازگشت</Text>
        </TouchableOpacity>
        <Text style={s.handRaisesTitle}>✋ صف دست بلند کردن ({handRaises.length})</Text>
      </View>

      {handRaises.length === 0 ? (
        <View style={s.emptyHandRaises}>
          <Text style={s.emptyIcon}>✋</Text>
          <Text style={s.emptyTxt}>کسی دست بلند نکرده است</Text>
        </View>
      ) : (
        <View style={s.handRaisesList}>
          {handRaises.map((hand: HandRaise, idx: number) => (
            <View key={hand.id} style={s.handRaiseCard}>
              <View style={s.handRaiseRank}>
                <Text style={s.handRaiseRankTxt}>#{idx + 1}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.handRaiseName}>{hand.userName}</Text>
                <Text style={s.handRaiseInfo}>
                  ⭐ {hand.userScore} امتیاز • {formatTime(hand.raisedAt)}
                </Text>
                {hand.question && (
                  <Text style={s.handRaiseQuestion}>❓ {hand.question}</Text>
                )}
              </View>
              {isOwner && (
                <View style={s.handRaiseActions}>
                  <TouchableOpacity style={[s.handRaiseActionBtn, { backgroundColor: '#059669' }]} onPress={() => onApprove(hand.id)}>
                    <Text style={s.handRaiseActionTxt}>✅ اجازه</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.handRaiseActionBtn, { backgroundColor: '#dc2626' }]} onPress={() => onReject(hand.id)}>
                    <Text style={s.handRaiseActionTxt}>❌ رد</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

// ══════════════════════════════════════════════════════════
//  نمایش‌دهنده فایل
// ══════════════════════════════════════════════════════════
function FileViewer({ file, onClose }: { file: MaterialFile; onClose: () => void }) {
  if (Platform.OS !== 'web') {
    return (
      <View style={s.fileViewerOverlay}>
        <View style={s.fileViewerContent}>
          <Text style={s.fileViewerTxt}>نمایش فایل در موبایل پشتیبانی نمی‌شود</Text>
          <TouchableOpacity style={s.closeBtn} onPress={onClose}>
            <Text style={s.closeBtnTxt}>بستن</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={s.fileViewerOverlay}>
      <View style={s.fileViewerContent}>
        <View style={s.fileViewerHeader}>
          <Text style={s.fileViewerTitle}>{file.name}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity style={[s.closeBtn, { backgroundColor: '#0891b2' }]} onPress={() => downloadBase64File(file.data, file.name)}>
              <Text style={s.closeBtnTxt}>📥 دانلود</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.closeBtn} onPress={onClose}>
              <Text style={s.closeBtnTxt}>✕</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={s.fileViewerBody}>
          {file.type === 'pdf' && (
            <iframe src={file.data} style={{ width: '100%', height: '100%', border: 'none' }} title={file.name} />
          )}
          {file.type === 'image' && (
            <img src={file.data} alt={file.name} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
          )}
          {file.type === 'video' && (
            <video src={file.data} controls style={{ width: '100%', height: '100%' }}>
              مرورگر شما از ویدیو پشتیبانی نمی‌کند
            </video>
          )}
          {file.type === 'audio' && (
            <audio src={file.data} controls style={{ width: '100%' }}>
              مرورگر شما از صوت پشتیبانی نمی‌کند
            </audio>
          )}
          {(file.type === 'document' || file.type === 'presentation') && (
            <View style={s.unsupportedFile}>
              <Text style={s.unsupportedIcon}>{getFileIcon(file.type)}</Text>
              <Text style={s.unsupportedTxt}>این نوع فایل قابل نمایش نیست</Text>
              <Text style={s.unsupportedSub}>لطفاً فایل را دانلود کنید</Text>
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

// ══════════════════════════════════════════════════════════
//  نماهای ساخت اتاق
// ══════════════════════════════════════════════════════════
function ClassroomView({ rooms, favorites, profile, onCreateRoom, onJoinRoom, onDeleteRoom, onToggleFavorite }: any) {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [roomDesc, setRoomDesc] = useState('');

  const handleCreate = async () => {
    if (!roomName.trim()) {
      if (Platform.OS === 'web') window.alert('نام اتاق را وارد کنید');
      else Alert.alert('خطا', 'نام اتاق را وارد کنید');
      return;
    }
    await onCreateRoom(roomName, roomDesc);
    setRoomName('');
    setRoomDesc('');
    setShowCreateForm(false);
  };

  return (
    <View style={s.card}>
      <Text style={s.h2}>📚 کلاس درس</Text>
      <Text style={s.hint}>محیط آموزشی با تخته سفید، اشتراک‌گذاری صفحه، و مواد درسی</Text>

      {!showCreateForm ? (
        <TouchableOpacity style={s.btnPrimary} onPress={() => setShowCreateForm(true)}>
          <Text style={s.btnTxt}>➕ ساخت کلاس جدید</Text>
        </TouchableOpacity>
      ) : (
        <View style={s.createForm}>
          <TextInput style={s.input} value={roomName} onChangeText={setRoomName} placeholder="نام کلاس (مثلاً: ریاضی فصل ۳)" placeholderTextColor="#94a3b8" />
          <TextInput style={[s.input, { minHeight: 60 }]} value={roomDesc} onChangeText={setRoomDesc} placeholder="توضیحات (اختیاری)" placeholderTextColor="#94a3b8" multiline />
          <View style={s.btnRow}>
            <TouchableOpacity style={[s.btn, { flex: 1, backgroundColor: '#64748b' }]} onPress={() => setShowCreateForm(false)}>
              <Text style={s.btnTxt}>انصراف</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.btn, { flex: 2, backgroundColor: '#059669' }]} onPress={handleCreate}>
              <Text style={s.btnTxt}>✅ ساخت کلاس</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {rooms.length > 0 && (
        <View style={{ marginTop: 16 }}>
          <Text style={s.h2}>📋 کلاس‌های شما ({rooms.length})</Text>
          {rooms.map((room: Room) => (
            <RoomCard key={room.id} room={room} isFavorite={favorites.includes(room.id)} isOwner={room.ownerId === profile.userId} onJoin={() => onJoinRoom(room)} onDelete={() => onDeleteRoom(room.id)} onToggleFavorite={() => onToggleFavorite(room.id)} />
          ))}
        </View>
      )}
    </View>
  );
}

function SeminarView({ rooms, favorites, profile, onCreateRoom, onJoinRoom, onDeleteRoom, onToggleFavorite }: any) {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [seminarName, setSeminarName] = useState('');
  const [seminarDesc, setSeminarDesc] = useState('');

  const handleCreate = async () => {
    if (!seminarName.trim()) {
      if (Platform.OS === 'web') window.alert('نام سمینار را وارد کنید');
      else Alert.alert('خطا', 'نام سمینار را وارد کنید');
      return;
    }
    await onCreateRoom(seminarName, seminarDesc);
    setSeminarName('');
    setSeminarDesc('');
    setShowCreateForm(false);
  };

  return (
    <View style={s.card}>
      <Text style={s.h2}>🎤 سمینار</Text>
      <Text style={s.hint}>ارائه تخصصی با پرسش و پاسخ، مواد درسی، و نظرسنجی</Text>

      {!showCreateForm ? (
        <TouchableOpacity style={s.btnPrimary} onPress={() => setShowCreateForm(true)}>
          <Text style={s.btnTxt}>➕ ساخت سمینار جدید</Text>
        </TouchableOpacity>
      ) : (
        <View style={s.createForm}>
          <TextInput style={s.input} value={seminarName} onChangeText={setSeminarName} placeholder="نام سمینار (مثلاً: هوش مصنوعی در پزشکی)" placeholderTextColor="#94a3b8" />
          <TextInput style={[s.input, { minHeight: 80 }]} value={seminarDesc} onChangeText={setSeminarDesc} placeholder="توضیحات (اختیاری)" placeholderTextColor="#94a3b8" multiline />
          <View style={s.btnRow}>
            <TouchableOpacity style={[s.btn, { flex: 1, backgroundColor: '#64748b' }]} onPress={() => setShowCreateForm(false)}>
              <Text style={s.btnTxt}>انصراف</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.btn, { flex: 2, backgroundColor: '#059669' }]} onPress={handleCreate}>
              <Text style={s.btnTxt}>✅ ساخت سمینار</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {rooms.length > 0 && (
        <View style={{ marginTop: 16 }}>
          <Text style={s.h2}>📋 سمینارهای شما ({rooms.length})</Text>
          {rooms.map((room: Room) => (
            <RoomCard key={room.id} room={room} isFavorite={favorites.includes(room.id)} isOwner={room.ownerId === profile.userId} onJoin={() => onJoinRoom(room)} onDelete={() => onDeleteRoom(room.id)} onToggleFavorite={() => onToggleFavorite(room.id)} />
          ))}
        </View>
      )}
    </View>
  );
}

function MeetingView({ rooms, favorites, profile, onCreateRoom, onJoinRoom, onDeleteRoom, onToggleFavorite }: any) {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [meetingName, setMeetingName] = useState('');
  const [meetingDesc, setMeetingDesc] = useState('');

  const handleCreate = async () => {
    if (!meetingName.trim()) {
      if (Platform.OS === 'web') window.alert('نام جلسه را وارد کنید');
      else Alert.alert('خطا', 'نام جلسه را وارد کنید');
      return;
    }
    await onCreateRoom(meetingName, meetingDesc);
    setMeetingName('');
    setMeetingDesc('');
    setShowCreateForm(false);
  };

  return (
    <View style={s.card}>
      <Text style={s.h2}>💼 جلسه کاری</Text>
      <Text style={s.hint}>جلسه تیمی با تعامل همه اعضا</Text>

      {!showCreateForm ? (
        <TouchableOpacity style={s.btnPrimary} onPress={() => setShowCreateForm(true)}>
          <Text style={s.btnTxt}>➕ ساخت جلسه جدید</Text>
        </TouchableOpacity>
      ) : (
        <View style={s.createForm}>
          <TextInput style={s.input} value={meetingName} onChangeText={setMeetingName} placeholder="نام جلسه (مثلاً: جلسه هفتگی تیم)" placeholderTextColor="#94a3b8" />
          <TextInput style={[s.input, { minHeight: 60 }]} value={meetingDesc} onChangeText={setMeetingDesc} placeholder="دستور جلسه (اختیاری)" placeholderTextColor="#94a3b8" multiline />
          <View style={s.btnRow}>
            <TouchableOpacity style={[s.btn, { flex: 1, backgroundColor: '#64748b' }]} onPress={() => setShowCreateForm(false)}>
              <Text style={s.btnTxt}>انصراف</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.btn, { flex: 2, backgroundColor: '#059669' }]} onPress={handleCreate}>
              <Text style={s.btnTxt}>✅ ساخت جلسه</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {rooms.length > 0 && (
        <View style={{ marginTop: 16 }}>
          <Text style={s.h2}>📋 جلسات شما ({rooms.length})</Text>
          {rooms.map((room: Room) => (
            <RoomCard key={room.id} room={room} isFavorite={favorites.includes(room.id)} isOwner={room.ownerId === profile.userId} onJoin={() => onJoinRoom(room)} onDelete={() => onDeleteRoom(room.id)} onToggleFavorite={() => onToggleFavorite(room.id)} />
          ))}
        </View>
      )}
    </View>
  );
}

function RoomCard({ room, isFavorite, isOwner, onJoin, onDelete, onToggleFavorite }: any) {
  return (
    <View style={s.roomCard}>
      <View style={s.roomCardHeader}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={s.roomCardName}>{room.name}</Text>
            <TouchableOpacity onPress={onToggleFavorite}>
              <Text style={{ fontSize: 16 }}>{isFavorite ? '⭐' : '☆'}</Text>
            </TouchableOpacity>
          </View>
          <Text style={s.roomCardDate}>{formatTime(room.createdAt)}</Text>
        </View>
        {isOwner && (
          <TouchableOpacity onPress={onDelete} style={s.deleteRoomBtn}>
            <Text style={s.deleteRoomBtnTxt}>🗑️</Text>
          </TouchableOpacity>
        )}
      </View>
      {room.description && (
        <Text style={s.roomCardDesc} numberOfLines={2}>{room.description}</Text>
      )}
      <Text style={s.roomCardInfo}>
        👤 میزبان: {room.ownerName} • 👥 {room.maxParticipants} نفر
      </Text>
      <TouchableOpacity style={s.joinBtn} onPress={onJoin}>
        <Text style={s.joinBtnTxt}>ورود به اتاق →</Text>
      </TouchableOpacity>
    </View>
  );
}

function UserStatsCard({ profile }: { profile: UserProfile }) {
  const [score, setScore] = useState<UserScore | null>(null);

  useEffect(() => {
    ScoreStorage.getScore(profile.userId).then(setScore);
  }, [profile.userId]);

  const badge = score ? getScoreBadge(score.totalScore) : { label: '🌱 تازه‌کار', color: '#94a3b8' };

  return (
    <View style={s.statsCard}>
      <Text style={s.statsTitle}>📊 کارنامه شما</Text>
      <View style={s.statsGrid}>
        <View style={s.statItem}>
          <Text style={s.statValue}>{score?.totalScore || 0}</Text>
          <Text style={s.statLabel}>امتیاز کل</Text>
        </View>
        <View style={s.statItem}>
          <Text style={s.statValue}>{score?.questionsAsked || 0}</Text>
          <Text style={s.statLabel}>سوالات</Text>
        </View>
        <View style={s.statItem}>
          <Text style={s.statValue}>{score?.correctAnswers || 0}</Text>
          <Text style={s.statLabel}>پاسخ درست</Text>
        </View>
        <View style={s.statItem}>
          <Text style={s.statValue}>{score?.attendanceRate || 0}%</Text>
          <Text style={s.statLabel}>حضور</Text>
        </View>
      </View>
      <View style={[s.badgeBox, { backgroundColor: badge.color + '20', borderColor: badge.color }]}>
        <Text style={[s.badgeTxt, { color: badge.color }]}>{badge.label}</Text>
      </View>
    </View>
  );
}

function ExhibitionView() {
  return (
    <View style={s.card}>
      <Text style={s.h2}>🏪 نمایشگاه</Text>
      <Text style={s.hint}>نمایش محصولات/خدمات با امکان مذاکره</Text>
      <View style={s.placeholderBox}>
        <Text style={s.placeholderIcon}>🛍️</Text>
        <Text style={s.placeholderTxt}>نمایشگاه (در حال ساخت)</Text>
      </View>
    </View>
  );
}

function InterviewView() {
  return (
    <View style={s.card}>
      <Text style={s.h2}>🎙️ مصاحبه</Text>
      <Text style={s.hint}>مصاحبه دوطرفه با تماشاچیان</Text>
      <View style={s.placeholderBox}>
        <Text style={s.placeholderIcon}>🎤</Text>
        <Text style={s.placeholderTxt}>مصاحبه (در حال ساخت)</Text>
      </View>
    </View>
  );
}

// ══════════════════════════════════════════════════════════
//  استایل‌ها
// ══════════════════════════════════════════════════════════
const s = StyleSheet.create({
  fullScreenContainer: { flex: 1, backgroundColor: '#0a0f1e' },
  loadingContainer: { flex: 1, backgroundColor: '#0a0f1e', justifyContent: 'center', alignItems: 'center' },
  loadingTxt: { color: '#e2e8f0', fontSize: 14, marginTop: 12 },

  header: { backgroundColor: '#111a2e', paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: '#1e293b' },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  backBtn: { backgroundColor: '#7c3aed', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: '#d4af37' },
  backBtnTxt: { color: '#fff', fontSize: 12, fontWeight: 'bold' },
  title: { color: '#fff', fontSize: 20, fontWeight: 'bold' },
  subtitle: { color: '#94a3b8', fontSize: 11, marginTop: 2 },
  refreshBtn: { backgroundColor: '#1e293b', width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  refreshBtnTxt: { fontSize: 18 },

  roomHeader: { backgroundColor: '#111a2e', paddingVertical: 12, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: '#1e293b', flexDirection: 'row', alignItems: 'center', gap: 12 },
  roomTitle: { color: '#fff', fontSize: 18, fontWeight: 'bold' },
  roomSubtitle: { color: '#94a3b8', fontSize: 11, marginTop: 2 },
  headerBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  headerBtnTxt: { color: '#fff', fontSize: 11, fontWeight: 'bold' },

  classModeBar: { backgroundColor: '#1e293b', padding: 10, flexDirection: 'row', alignItems: 'center', gap: 10 },
  classModeLabel: { color: '#e2e8f0', fontSize: 12, fontWeight: 'bold' },
  classModeBtn: { backgroundColor: '#0a0f1e', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, marginRight: 6, borderWidth: 1, borderColor: '#334155' },
  classModeBtnActive: { backgroundColor: '#7c3aed', borderColor: '#7c3aed' },
  classModeBtnTxt: { color: '#e2e8f0', fontSize: 11, fontWeight: 'bold' },

  page: { flex: 1 },
  card: { backgroundColor: '#111a2e', borderRadius: 14, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: '#1e293b' },
  h2: { color: '#e2e8f0', fontSize: 15, fontWeight: 'bold', marginBottom: 8 },
  hint: { color: '#64748b', fontSize: 11, marginTop: 2, marginBottom: 10 },

  roomTypeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  roomTypeCard: { backgroundColor: '#0a0f1e', borderRadius: 12, padding: 12, alignItems: 'center', width: '30%', flexGrow: 1, borderWidth: 2, borderColor: '#334155' },
  roomTypeCardActive: { borderColor: '#7c3aed', backgroundColor: '#1e1b4b' },
  roomTypeIcon: { fontSize: 24, marginBottom: 4 },
  roomTypeName: { color: '#e2e8f0', fontSize: 11, fontWeight: 'bold', textAlign: 'center' },
  roomTypeDesc: { color: '#64748b', fontSize: 9, textAlign: 'center', marginTop: 4 },

  placeholderBox: { backgroundColor: '#0a0f1e', borderRadius: 12, padding: 20, alignItems: 'center', marginBottom: 12, borderWidth: 1, borderColor: '#334155' },
  placeholderIcon: { fontSize: 48, marginBottom: 10 },
  placeholderTxt: { color: '#e2e8f0', fontSize: 14, fontWeight: 'bold', marginBottom: 8 },

  btnPrimary: { backgroundColor: '#7c3aed', borderRadius: 10, padding: 12, alignItems: 'center', borderWidth: 1, borderColor: '#d4af37' },
  btn: { padding: 12, borderRadius: 10, alignItems: 'center' },
  btnTxt: { color: '#fff', fontWeight: 'bold', fontSize: 13 },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: 10 },

  createForm: { marginTop: 12 },
  input: { backgroundColor: '#0a0f1e', color: '#fff', padding: 12, borderRadius: 10, borderWidth: 1, borderColor: '#334155', marginBottom: 10 },

  roomCard: { backgroundColor: '#0a0f1e', borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: '#334155' },
  roomCardHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  roomCardName: { color: '#e2e8f0', fontSize: 14, fontWeight: 'bold' },
  roomCardDate: { color: '#94a3b8', fontSize: 10, marginTop: 2 },
  roomCardDesc: { color: '#94a3b8', fontSize: 11, marginBottom: 6 },
  roomCardInfo: { color: '#64748b', fontSize: 11, marginBottom: 10 },
  joinBtn: { backgroundColor: '#059669', borderRadius: 8, padding: 10, alignItems: 'center' },
  joinBtnTxt: { color: '#fff', fontWeight: 'bold', fontSize: 12 },
  deleteRoomBtn: { backgroundColor: '#dc2626', width: 32, height: 32, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  deleteRoomBtnTxt: { fontSize: 14 },

  statsCard: { backgroundColor: '#111a2e', borderRadius: 14, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: '#1e293b' },
  statsTitle: { color: '#e2e8f0', fontSize: 15, fontWeight: 'bold', marginBottom: 12, textAlign: 'center' },
  statsGrid: { flexDirection: 'row', justifyContent: 'space-around', marginBottom: 12 },
  statItem: { alignItems: 'center' },
  statValue: { color: '#00ff88', fontSize: 20, fontWeight: 'bold' },
  statLabel: { color: '#94a3b8', fontSize: 10, marginTop: 4 },
  badgeBox: { padding: 10, borderRadius: 10, alignItems: 'center', borderWidth: 2 },
  badgeTxt: { fontSize: 14, fontWeight: 'bold' },

  roomContent: { flex: 1, padding: 14 },
  
  mediaContainer: { flexDirection: 'row', gap: 12, marginBottom: 14, flexWrap: 'wrap' },
  localVideoBox: { flex: 1, minWidth: 150, backgroundColor: '#000', borderRadius: 12, overflow: 'hidden', position: 'relative', height: 200 },
  videoLabel: { position: 'absolute', top: 10, left: 10, backgroundColor: 'rgba(0,0,0,0.7)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, color: '#fff', fontSize: 12, fontWeight: 'bold', zIndex: 10 },
  video: { width: '100%', height: '100%', backgroundColor: '#000', transform: 'scaleX(-1)' },
  videoPlaceholder: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'center', alignItems: 'center', backgroundColor: '#1e293b' },
  videoPlaceholderTxt: { color: '#94a3b8', fontSize: 14, marginBottom: 10 },
  startMediaBtn: { backgroundColor: '#7c3aed', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8 },
  startMediaBtnTxt: { color: '#fff', fontSize: 12, fontWeight: 'bold' },
  screenShareBox: { flex: 1, minWidth: 150, backgroundColor: '#000', borderRadius: 12, overflow: 'hidden', position: 'relative', height: 250 },
  screenVideo: { width: '100%', height: '100%', backgroundColor: '#000' },
  
  mediaControls: { flexDirection: 'row', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginBottom: 14 },
  mediaBtn: { backgroundColor: '#334155', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  mediaBtnDanger: { backgroundColor: '#dc2626' },
  mediaBtnPrimary: { backgroundColor: '#0891b2' },
  mediaBtnTxt: { color: '#fff', fontSize: 12, fontWeight: 'bold' },

  stageArea: { backgroundColor: '#000', borderRadius: 12, height: 180, justifyContent: 'center', alignItems: 'center', marginBottom: 14 },
  stagePlaceholder: { color: '#fff', fontSize: 18, fontWeight: 'bold' },
  stageSubtext: { color: '#94a3b8', fontSize: 11, marginTop: 8 },

  chatArea: { flex: 1, backgroundColor: '#111a2e', borderRadius: 12, padding: 12, marginBottom: 12 },
  chatTitle: { color: '#e2e8f0', fontSize: 14, fontWeight: 'bold', marginBottom: 10 },
  chatMessages: { flex: 1, maxHeight: 200, marginBottom: 10 },
  chatMessage: { marginBottom: 10, backgroundColor: '#0a0f1e', padding: 10, borderRadius: 8 },
  chatMessageHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  chatSender: { color: '#7c3aed', fontSize: 11, fontWeight: 'bold' },
  chatTime: { color: '#64748b', fontSize: 9 },
  chatText: { color: '#e2e8f0', fontSize: 12 },
  emptyChat: { color: '#64748b', fontSize: 12, textAlign: 'center', padding: 20 },
  chatInputRow: { flexDirection: 'row', gap: 8 },
  chatInput: { flex: 1, backgroundColor: '#0a0f1e', color: '#fff', padding: 10, borderRadius: 8, borderWidth: 1, borderColor: '#334155' },
  sendBtn: { backgroundColor: '#7c3aed', paddingHorizontal: 16, borderRadius: 8, justifyContent: 'center' },
  sendBtnTxt: { color: '#fff', fontWeight: 'bold', fontSize: 12 },

  fileLink: { backgroundColor: '#1e293b', padding: 8, borderRadius: 8, marginTop: 6 },
  fileLinkTxt: { color: '#0891b2', fontSize: 11, fontWeight: 'bold' },

  raiseHandBtn: { backgroundColor: '#d97706', padding: 14, borderRadius: 10, alignItems: 'center', borderWidth: 2, borderColor: '#fbbf24' },
  raiseHandBtnActive: { backgroundColor: '#dc2626', borderColor: '#fca5a5' },
  raiseHandBtnTxt: { color: '#fff', fontWeight: 'bold', fontSize: 13 },

  materialsContainer: { flex: 1, padding: 14 },
  materialsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 10 },
  materialsTitle: { color: '#e2e8f0', fontSize: 16, fontWeight: 'bold', flex: 1, textAlign: 'center' },
  uploadBtn: { backgroundColor: '#059669', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: '#d4af37' },
  uploadBtnTxt: { color: '#fff', fontWeight: 'bold', fontSize: 12 },

  categoryFilter: { marginBottom: 16 },
  filterLabel: { color: '#94a3b8', fontSize: 11, marginBottom: 6 },
  categoryChip: { backgroundColor: '#1e293b', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, marginRight: 6, borderWidth: 1, borderColor: '#334155' },
  categoryChipActive: { backgroundColor: '#7c3aed', borderColor: '#7c3aed' },
  categoryChipTxt: { color: '#94a3b8', fontSize: 11, fontWeight: 'bold' },
  categoryChipTxtActive: { color: '#fff' },

  emptyMaterials: { alignItems: 'center', padding: 40 },
  emptyIcon: { fontSize: 64, marginBottom: 12 },
  emptyTxt: { color: '#e2e8f0', fontSize: 14, fontWeight: 'bold', marginBottom: 6 },

  materialsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  materialCard: { backgroundColor: '#111a2e', borderRadius: 12, padding: 12, width: '48%', borderWidth: 1, borderColor: '#334155' },
  materialIcon: { fontSize: 32, marginBottom: 8 },
  materialName: { color: '#e2e8f0', fontSize: 12, fontWeight: 'bold', marginBottom: 4 },
  materialSize: { color: '#94a3b8', fontSize: 10, marginBottom: 4 },
  materialCategory: { color: '#7c3aed', fontSize: 10, fontWeight: 'bold', marginBottom: 8 },
  materialActions: { flexDirection: 'row', gap: 4 },
  materialActionBtn: { flex: 1, padding: 6, borderRadius: 6, alignItems: 'center' },
  materialActionTxt: { color: '#fff', fontSize: 9, fontWeight: 'bold' },

  handRaisesContainer: { flex: 1, padding: 14 },
  handRaisesHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 10 },
  handRaisesTitle: { color: '#e2e8f0', fontSize: 16, fontWeight: 'bold', flex: 1, textAlign: 'center' },
  emptyHandRaises: { alignItems: 'center', padding: 40 },
  handRaisesList: { gap: 10 },
  handRaiseCard: { backgroundColor: '#111a2e', borderRadius: 12, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#334155' },
  handRaiseRank: { backgroundColor: '#7c3aed', width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  handRaiseRankTxt: { color: '#fff', fontSize: 14, fontWeight: 'bold' },
  handRaiseName: { color: '#e2e8f0', fontSize: 14, fontWeight: 'bold' },
  handRaiseInfo: { color: '#94a3b8', fontSize: 10, marginTop: 2 },
  handRaiseQuestion: { color: '#0891b2', fontSize: 11, marginTop: 4, fontStyle: 'italic' },
  handRaiseActions: { flexDirection: 'column', gap: 6 },
  handRaiseActionBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6, alignItems: 'center' },
  handRaiseActionTxt: { color: '#fff', fontSize: 10, fontWeight: 'bold' },

  fileViewerOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.95)', justifyContent: 'center', alignItems: 'center', zIndex: 9999 },
  fileViewerContent: { width: '95%', height: '95%', backgroundColor: '#111a2e', borderRadius: 12, overflow: 'hidden' },
  fileViewerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 12, backgroundColor: '#0a0f1e', borderBottomWidth: 1, borderBottomColor: '#334155' },
  fileViewerTitle: { color: '#e2e8f0', fontSize: 14, fontWeight: 'bold', flex: 1 },
  closeBtn: { backgroundColor: '#dc2626', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  closeBtnTxt: { color: '#fff', fontWeight: 'bold', fontSize: 12 },
  fileViewerBody: { flex: 1, padding: 12 },
  fileViewerTxt: { color: '#e2e8f0', fontSize: 14, textAlign: 'center', marginBottom: 12 },

  unsupportedFile: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  unsupportedIcon: { fontSize: 64, marginBottom: 12 },
  unsupportedTxt: { color: '#e2e8f0', fontSize: 14, fontWeight: 'bold', marginBottom: 6 },
  unsupportedSub: { color: '#94a3b8', fontSize: 11, marginBottom: 16 },

  infoBox: { backgroundColor: '#1e293b', borderRadius: 10, padding: 12, marginTop: 12, borderLeftWidth: 3, borderLeftColor: '#7c3aed' },
  infoTxt: { color: '#e2e8f0', fontSize: 11, lineHeight: 17 },
});