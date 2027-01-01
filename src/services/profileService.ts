import {
  doc,
  getDoc,
  setDoc,
  collection,
  getDocs,
  query,
  limit,
  where,
  orderBy,
  writeBatch,
  deleteField,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import { compressBase64Image } from '../lib/imageUtils';

export type ProfileCardTheme = 'cyberpunk' | 'shrine' | 'dark_fantasy' | 'adventure' | 'cosmic';

export type OtakuArchetype = 
  | 'strategist'
  | 'nomad'
  | 'noble_heart'
  | 'night_philosopher'
  | 'chaos_hunter'
  | 'peace_guardian';

export interface HonorPillar {
  animeId: string;
  animeTitle: string;
  coverUrl?: string;
  label: string;
  rating?: number;
}

export interface UserProfile {
  userId: string;
  customAvatarUrl?: string;
  customBannerUrl?: string;
  equippedFrameId?: string; // ID da moldura equipada na foto de perfil
  isPublicList?: boolean;
  publicUsername?: string;
  publicUsernameLower?: string;
  publicBio?: string;
  honoraryTitle?: string; // Título honorário personalizado
  email?: string; // Usado apenas em memória para a sessão autenticada (nunca salvo em user_profiles públicos)
  isDeveloperAdmin?: boolean;
  usernameLastChangedAt?: string;
  featuredBadges?: string[]; // IDs das insígnias equipadas no perfil
  favoriteAnimeIds?: string[]; // IDs/títulos dos animes favoritos em destaque
  following?: string[]; // Lista de userIds ou nicks de amigos seguidos
  followersCount?: number;
  updatedAt?: string;
  // Novos campos da Crônica Otaku / Passaporte
  cardTheme?: ProfileCardTheme;
  archetype?: OtakuArchetype;
  honorPillars?: HonorPillar[];
  quote?: string;
}

const LOCAL_STORAGE_KEY_PREFIX = 'wanime_user_profile_';
const LOCAL_FOLLOWING_KEY_PREFIX = 'wanime_following_';

/**
 * Assinatura Criptográfica Unidirecional (SHA-256) do Administrador Mestre do Sistema
 * O e-mail nunca é exposto em texto aberto no código-fonte nem nos pacotes compilados da aplicação.
 */
const MASTER_ADMIN_HASH = '2b9cdc4a80571e07e5c24bd41315e1db5e686ed80dda7f820a1913b2a3439ca4';

function calculateSHA256Sync(str: string): string {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const bytes = new TextEncoder().encode(str);
  const bitLen = bytes.length * 8;
  const numBlocks = ((bytes.length + 8) >> 6) + 1;
  const blocks = new Uint32Array(numBlocks * 16);
  for (let i = 0; i < bytes.length; i++) {
    blocks[i >> 2] |= bytes[i] << (24 - (i % 4) * 8);
  }
  blocks[bytes.length >> 2] |= 0x80 << (24 - (bytes.length % 4) * 8);
  blocks[numBlocks * 16 - 1] = bitLen;
  for (let b = 0; b < numBlocks; b++) {
    const W = new Uint32Array(64);
    for (let t = 0; t < 16; t++) W[t] = blocks[b * 16 + t];
    for (let t = 16; t < 64; t++) {
      const s0 = ((W[t - 15] >>> 7) | (W[t - 15] << 25)) ^ ((W[t - 15] >>> 18) | (W[t - 15] << 14)) ^ (W[t - 15] >>> 3);
      const s1 = ((W[t - 2] >>> 17) | (W[t - 2] << 15)) ^ ((W[t - 2] >>> 19) | (W[t - 2] << 13)) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
    }
    let [A, B, C, D, E, F, G, Hh] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = ((E >>> 6) | (E << 26)) ^ ((E >>> 11) | (E << 21)) ^ ((E >>> 25) | (E << 7));
      const ch = (E & F) ^ ((~E) & G);
      const temp1 = (Hh + S1 + ch + K[t] + W[t]) >>> 0;
      const S0 = ((A >>> 2) | (A << 30)) ^ ((A >>> 13) | (A << 19)) ^ ((A >>> 22) | (A << 10));
      const maj = (A & B) ^ (A & C) ^ (B & C);
      const temp2 = (S0 + maj) >>> 0;
      Hh = G; G = F; F = E; E = (D + temp1) >>> 0; D = C; C = B; B = A; A = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + A) >>> 0; H[1] = (H[1] + B) >>> 0; H[2] = (H[2] + C) >>> 0; H[3] = (H[3] + D) >>> 0;
    H[4] = (H[4] + E) >>> 0; H[5] = (H[5] + F) >>> 0; H[6] = (H[6] + G) >>> 0; H[7] = (H[7] + Hh) >>> 0;
  }
  return Array.from(H).map((x) => x.toString(16).padStart(8, '0')).join('');
}

export const isDeveloperEmail = (email?: string | null): boolean => {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return calculateSHA256Sync(normalized) === MASTER_ADMIN_HASH;
};

/**
 * Sincroniza o UID do Administrador Mestre na coleção protegida 'admins' do Firestore
 */
export async function syncMasterAdminPrivilege(userId: string, email?: string | null): Promise<boolean> {
  if (!userId || !email) return false;
  if (!isDeveloperEmail(email)) return false;
  try {
    const adminDocRef = doc(db, 'admins', userId);
    await setDoc(adminDocRef, {
      role: 'admin',
      claimedAt: new Date().toISOString(),
    }, { merge: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * Normaliza um username para comparação única (minúsculo, sem @ e caracteres limpos)
 */
export const normalizeUsername = (username: string): string => {
  return (username || '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_-]/g, '');
};

/**
 * Verifica se um Nickname (publicUsername) está disponível para uso.
 * Usa reserva pontual usernames/{nick} (1 leitura) + fallback indexado para perfis legados.
 * Em caso de falha de rede/servidor, BLOQUEIA em vez de liberar indevidamente.
 */
export const checkUsernameAvailability = async (
  desiredUsername: string,
  currentUserId: string,
  currentUserEmail?: string
): Promise<{ available: boolean; error?: string }> => {
  const clean = normalizeUsername(desiredUsername);
  if (!clean || clean.length < 2) {
    return { available: false, error: 'O Nick deve ter pelo menos 2 caracteres.' };
  }

  const effectiveEmail = (
    currentUserEmail ||
    auth.currentUser?.email ||
    ''
  ).trim().toLowerCase();

  const isDevUser = isDeveloperEmail(effectiveEmail);

  // O nick @Lanskyy é exclusivo da conta oficial de administrador
  if (clean === 'lanskyy' || clean === 'lansky') {
    if (isDevUser) {
      return { available: true };
    }
    return {
      available: false,
      error: 'O nick @Lanskyy é exclusivo da conta oficial de administrador.'
    };
  }

  try {
    // 1. Consulta direta no índice atômico usernames/{clean}
    const usernameRef = doc(db, 'usernames', clean);
    const usernameSnap = await getDoc(usernameRef);
    if (usernameSnap.exists()) {
      const ownerId = (usernameSnap.data() as { userId?: string }).userId;
      if (ownerId && ownerId !== currentUserId) {
        return {
          available: false,
          error: `O Nick "@${clean}" já está em uso por outro usuário. Por favor, escolha outro.`
        };
      }
      return { available: true };
    }

    // 2. Fallback indexado para perfis antigos ainda sem documento em usernames/
    const colRef = collection(db, 'user_profiles');
    const legacySnap = await getDocs(
      query(colRef, where('publicUsernameLower', '==', clean), limit(5))
    );

    let isTaken = false;
    legacySnap.forEach((docSnap) => {
      if (isTaken) return;
      const data = docSnap.data() as UserProfile;
      const ownerId = data.userId || docSnap.id;
      if (ownerId !== currentUserId) {
        isTaken = true;
      }
    });

    if (isTaken) {
      return {
        available: false,
        error: `O Nick "@${clean}" já está em uso por outro usuário. Por favor, escolha outro.`
      };
    }

    return { available: true };
  } catch (error) {
    console.error('Erro ao verificar disponibilidade de nick:', error);
    return {
      available: false,
      error: 'Não foi possível verificar a disponibilidade do Nick agora. Verifique sua conexão e tente novamente.'
    };
  }
};

/**
 * Obtém o perfil customizado do usuário com sanitização e resolução de conflitos
 */
export const getUserProfile = async (userId: string): Promise<UserProfile | null> => {
  if (!userId) return null;

  // Sanitizador interno para garantir regras estritas e nunca persistir email em perfis públicos
  const sanitizeProfile = (prof: UserProfile): { profile: UserProfile; wasModified: boolean; hadLegacyEmail: boolean } => {
    let wasModified = false;
    const hadLegacyEmail = Boolean(prof.email);
    const cloned: UserProfile = { ...prof };
    delete cloned.email;

    const isOwnerSession = auth.currentUser?.uid === userId;
    const ownerEmail = isOwnerSession ? (auth.currentUser?.email || '').trim().toLowerCase() : '';
    const isOwnerEmailVerified = isOwnerSession && auth.currentUser?.emailVerified === true;
    const isDev = isOwnerSession
      ? isDeveloperEmail(ownerEmail) && isOwnerEmailVerified
      : Boolean(cloned.isDeveloperAdmin);

    if (isOwnerSession) {
      if (isDev && !cloned.isDeveloperAdmin) {
        cloned.isDeveloperAdmin = true;
        wasModified = true;
      } else if (!isDev && cloned.isDeveloperAdmin) {
        cloned.isDeveloperAdmin = false;
        wasModified = true;
      }
      if (!isDev) {
        const nick = normalizeUsername(cloned.publicUsername || '');
        if (nick === 'lanskyy' || nick === 'lansky') {
          cloned.publicUsername = ownerEmail ? ownerEmail.split('@')[0] : 'usuario';
          wasModified = true;
        }
      }
    }

    const expectedLower = normalizeUsername(cloned.publicUsername || '');
    if (expectedLower && cloned.publicUsernameLower !== expectedLower) {
      cloned.publicUsernameLower = expectedLower;
      wasModified = true;
    }

    return { profile: cloned, wasModified, hadLegacyEmail };
  };

  // Tentar carregar do localStorage primeiro para exibição ultra rápida
  const localCache = localStorage.getItem(`${LOCAL_STORAGE_KEY_PREFIX}${userId}`);
  let cachedProfile: UserProfile | null = null;
  if (localCache) {
    try {
      const parsed = JSON.parse(localCache);
      const { profile: sanitizedCache } = sanitizeProfile(parsed);
      cachedProfile = sanitizedCache;
    } catch (e) {
      console.warn('Erro ao ler cache local de perfil:', e);
    }
  }

  const path = `user_profiles/${userId}`;
  try {
    const docRef = doc(db, 'user_profiles', userId);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      const data = docSnap.data() as UserProfile;
      const merged: UserProfile = { ...data, userId };
      const { profile: sanitized, wasModified, hadLegacyEmail } = sanitizeProfile(merged);

      // Se for o próprio titular e o documento antigo ainda tinha email público ou não tinha índice de nick, sincroniza uma vez
      if (auth.currentUser?.uid === userId && (wasModified || hadLegacyEmail)) {
        try {
          const syncPayload: Record<string, any> = {
            userId,
            publicUsernameLower: sanitized.publicUsernameLower || '',
            isDeveloperAdmin: Boolean(sanitized.isDeveloperAdmin),
            updatedAt: new Date().toISOString(),
          };
          if (hadLegacyEmail) {
            syncPayload.email = deleteField();
          }
          if (sanitized.publicUsername) {
            syncPayload.publicUsername = sanitized.publicUsername;
          }
          const batch = writeBatch(db);
          batch.set(docRef, syncPayload, { merge: true });
          const cleanNick = normalizeUsername(sanitized.publicUsername || '');
          if (cleanNick && cleanNick.length >= 2) {
            const isReservedNick = cleanNick === 'lanskyy' || cleanNick === 'lansky';
            const isDevOwner = isDeveloperEmail(auth.currentUser?.email);
            if (!isReservedNick || isDevOwner) {
              const nickRef = doc(db, 'usernames', cleanNick);
              const existingNick = await getDoc(nickRef).catch(() => null);
              if (!existingNick || !existingNick.exists() || existingNick.data()?.userId === userId) {
                batch.set(nickRef, { userId, updatedAt: new Date().toISOString() });
              }
            }
          }
          await batch.commit();
        } catch (e) {
          console.warn('Aviso ao sincronizar índice/privacidade do perfil no Firestore:', e);
        }
      }

      localStorage.setItem(`${LOCAL_STORAGE_KEY_PREFIX}${userId}`, JSON.stringify(sanitized));
      return sanitized;
    }
  } catch (error: any) {
    const isOffline =
      error?.code === 'unavailable' ||
      (typeof error?.message === 'string' && (
        error.message.includes('offline') ||
        error.message.includes('unavailable') ||
        error.message.includes('Failed to get document')
      ));

    const isPermissionError =
      error?.code === 'permission-denied' ||
      (typeof error?.message === 'string' && error.message.toLowerCase().includes('permission'));

    if (isPermissionError) {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // Retornar cachedProfile se disponível
      }
    } else if (!isOffline) {
      console.warn('Aviso ao consultar perfil no Firestore:', error);
    }
  }

  return cachedProfile;
};

/**
 * Busca o perfil de um usuário pelo Nickname ou UserId usando consultas diretas e indexadas
 */
export const getUserProfileByUsername = async (username: string): Promise<UserProfile | null> => {
  if (!username) return null;
  const raw = username.trim();

  // 1. Tenta buscar diretamente pelo ID único do usuário primeiro (chave primária definitiva)
  try {
    const directProfile = await getUserProfile(raw);
    if (directProfile) return directProfile;
  } catch {
    // Continua para busca por nick
  }

  const clean = normalizeUsername(raw);
  const slugWithoutPerfil = clean.startsWith('perfil') ? normalizeUsername(clean.replace(/^perfil[-_]?/, '')) : clean;
  const candidateNicks = Array.from(new Set([clean, slugWithoutPerfil].filter((n) => n.length >= 2)));

  try {
    // 2. Consulta direta no índice atômico usernames/{nick} (1 leitura)
    for (const candidate of candidateNicks) {
      const nickSnap = await getDoc(doc(db, 'usernames', candidate));
      if (nickSnap.exists()) {
        const ownerId = (nickSnap.data() as { userId?: string }).userId;
        if (ownerId) {
          const resolved = await getUserProfile(ownerId);
          if (resolved) return resolved;
        }
      }
    }

    // 3. Fallback indexado por publicUsernameLower (para perfis antigos ainda não migrados)
    const colRef = collection(db, 'user_profiles');
    const matchingProfiles: UserProfile[] = [];

    for (const candidate of candidateNicks) {
      const snapshot = await getDocs(
        query(colRef, where('publicUsernameLower', '==', candidate), limit(5))
      );
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as UserProfile;
        const uid = data.userId || docSnap.id;
        if (!matchingProfiles.some((p) => p.userId === uid)) {
          const cleanCopy: UserProfile = { ...data, userId: uid };
          delete cleanCopy.email;
          matchingProfiles.push(cleanCopy);
        }
      });
    }

    if (matchingProfiles.length === 0) return null;

    // Desempate: usuário autenticado -> admin -> atualizado mais recentemente
    const currentUid = auth.currentUser?.uid;
    matchingProfiles.sort((a, b) => {
      if (currentUid && a.userId === currentUid) return -1;
      if (currentUid && b.userId === currentUid) return 1;

      const aIsDev = Boolean(a.isDeveloperAdmin);
      const bIsDev = Boolean(b.isDeveloperAdmin);
      if (aIsDev && !bIsDev) return -1;
      if (!aIsDev && bIsDev) return 1;

      const aTime = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      const bTime = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      return bTime - aTime;
    });

    return matchingProfiles[0];
  } catch (error) {
    console.error('Erro ao buscar perfil por username no Firestore:', error);
    return null;
  }
};

/**
 * Busca múltiplos perfis por prefixo indexado de @nick (sem varredura completa da coleção)
 */
export const searchUserProfilesByQuery = async (queryText: string, _currentUid?: string): Promise<UserProfile[]> => {
  if (!queryText || !queryText.trim()) return [];
  const clean = normalizeUsername(queryText);
  if (!clean) return [];

  try {
    const matchingMap = new Map<string, UserProfile>();

    // 1. Correspondência exata via índice usernames/{clean}
    if (clean.length >= 2) {
      const nickSnap = await getDoc(doc(db, 'usernames', clean)).catch(() => null);
      if (nickSnap?.exists()) {
        const ownerId = (nickSnap.data() as { userId?: string }).userId;
        if (ownerId) {
          const exactProfile = await getUserProfile(ownerId);
          if (exactProfile && exactProfile.publicUsername) {
            matchingMap.set(exactProfile.userId, exactProfile);
          }
        }
      }
    }

    // 2. Busca por prefixo indexado em publicUsernameLower
    const colRef = collection(db, 'user_profiles');
    const prefixSnap = await getDocs(
      query(
        colRef,
        where('publicUsernameLower', '>=', clean),
        where('publicUsernameLower', '<=', `${clean}\uf8ff`),
        limit(20)
      )
    );

    prefixSnap.forEach((docSnap) => {
      const data = docSnap.data() as UserProfile;
      const uid = data.userId || docSnap.id;
      if (!data.publicUsername) return;
      const cleanCopy: UserProfile = { ...data, userId: uid };
      delete cleanCopy.email;
      matchingMap.set(uid, cleanCopy);
    });

    const matching = Array.from(matchingMap.values());

    matching.sort((a, b) => {
      const uA = normalizeUsername(a.publicUsername || '');
      const uB = normalizeUsername(b.publicUsername || '');

      const exactA = uA === clean;
      const exactB = uB === clean;
      if (exactA && !exactB) return -1;
      if (!exactA && exactB) return 1;

      const startsA = uA.startsWith(clean);
      const startsB = uB.startsWith(clean);
      if (startsA && !startsB) return -1;
      if (!startsA && startsB) return 1;

      const timeA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      const timeB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      return timeB - timeA;
    });

    return matching.slice(0, 15);
  } catch (error) {
    console.error('Erro ao pesquisar perfis por query no Firestore:', error);
    return [];
  }
};

/**
 * Salva ou atualiza o perfil personalizado (avatar, banner, nickname, bio e privacidade)
 */
export const saveUserProfile = async (
  userId: string,
  profileData: Partial<UserProfile>
): Promise<UserProfile> => {
  const existing = await getUserProfile(userId);
  const isOwnerSession = auth.currentUser?.uid === userId;
  const userEmail = isOwnerSession ? (auth.currentUser?.email || '').trim().toLowerCase() : '';
  
  // Verificação estrita de privilégios administrativos (apenas sessão autenticada com e-mail verificado)
  const isDevAdmin = isOwnerSession && auth.currentUser?.emailVerified === true && isDeveloperEmail(userEmail);

  // Sincroniza permissões no banco de dados se for administrador mestre
  if (isDevAdmin) {
    syncMasterAdminPrivilege(userId, userEmail).catch(() => {});
  }

  let nextUsernameLastChangedAt = existing?.usernameLastChangedAt;

  // Verifica se o Nickname está sendo alterado
  if (profileData.publicUsername !== undefined) {
    const newNickClean = normalizeUsername(profileData.publicUsername);
    const currentNickClean = normalizeUsername(existing?.publicUsername || '');

    // Se usuário não for o admin e tentar pegar o nick exclusivo @Lanskyy
    if (!isDevAdmin && (newNickClean === 'lanskyy' || newNickClean === 'lansky')) {
      throw new Error('O nick @Lanskyy é exclusivo da conta oficial de administrador.');
    }

    if (newNickClean && newNickClean !== currentNickClean) {
      // 1. Verificação de Cooldown de 30 dias (Ignorado para o desenvolvedor oficial)
      if (!isDevAdmin && existing?.usernameLastChangedAt) {
        const lastChangedTime = new Date(existing.usernameLastChangedAt).getTime();
        const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
        const timeDiff = Date.now() - lastChangedTime;

        if (timeDiff < thirtyDaysMs) {
          const nextAllowedDate = new Date(lastChangedTime + thirtyDaysMs);
          const formattedDate = nextAllowedDate.toLocaleDateString('pt-BR');
          throw new Error(
            `O Nick só pode ser alterado uma vez a cada 30 dias. Próxima alteração liberada em: ${formattedDate}.`
          );
        }
      }

      // 2. Verificação de Nickname Único
      const isDevClaimingOfficialNick = isDevAdmin && (newNickClean === 'lanskyy' || newNickClean === 'lansky');
      if (!isDevClaimingOfficialNick) {
        const availability = await checkUsernameAvailability(newNickClean, userId, userEmail);
        if (!availability.available) {
          throw new Error(availability.error || 'Este Nick já está em uso por outro usuário.');
        }
      }

      nextUsernameLastChangedAt = new Date().toISOString();
    }
  }

  // Se não for dev admin e por algum motivo o nick for lanskyy, sanitiza para o identificador padrão
  let finalPublicUsername = profileData.publicUsername !== undefined ? profileData.publicUsername : (existing?.publicUsername || '');
  if (!isDevAdmin && (normalizeUsername(finalPublicUsername) === 'lanskyy' || normalizeUsername(finalPublicUsername) === 'lansky')) {
    finalPublicUsername = userEmail ? userEmail.split('@')[0] : 'usuario';
  }

  const previousNickClean = normalizeUsername(existing?.publicUsername || '');
  const finalNickClean = normalizeUsername(finalPublicUsername);

  const updated: UserProfile = {
    userId,
    customAvatarUrl: profileData.customAvatarUrl !== undefined ? profileData.customAvatarUrl : (existing?.customAvatarUrl || ''),
    customBannerUrl: profileData.customBannerUrl !== undefined ? profileData.customBannerUrl : (existing?.customBannerUrl || ''),
    isPublicList: true,
    publicUsername: finalPublicUsername,
    publicUsernameLower: finalNickClean,
    publicBio: profileData.publicBio !== undefined ? profileData.publicBio : (existing?.publicBio || ''),
    honoraryTitle: profileData.honoraryTitle !== undefined ? profileData.honoraryTitle : (existing?.honoraryTitle || ''),
    isDeveloperAdmin: isDevAdmin,
    usernameLastChangedAt: nextUsernameLastChangedAt || '',
    featuredBadges: profileData.featuredBadges !== undefined ? profileData.featuredBadges : (existing?.featuredBadges || []),
    favoriteAnimeIds: profileData.favoriteAnimeIds !== undefined ? profileData.favoriteAnimeIds : (existing?.favoriteAnimeIds || []),
    following: profileData.following !== undefined ? profileData.following : (existing?.following || []),
    updatedAt: new Date().toISOString(),
    cardTheme: profileData.cardTheme !== undefined ? profileData.cardTheme : (existing?.cardTheme || 'cyberpunk'),
    archetype: profileData.archetype !== undefined ? profileData.archetype : (existing?.archetype || 'noble_heart'),
    honorPillars: profileData.honorPillars !== undefined ? profileData.honorPillars : (existing?.honorPillars || []),
    quote: profileData.quote !== undefined ? profileData.quote : (existing?.quote || ''),
  };

  // Garante que imagens em base64 sejam comprimidas antes de salvar no Firestore
  // O Firestore tem um limite estrito de 1.048.576 bytes (1MB) por documento.
  if (updated.customAvatarUrl && (updated.customAvatarUrl.startsWith('data:') || updated.customAvatarUrl.length > 50_000)) {
    try {
      updated.customAvatarUrl = await compressBase64Image(updated.customAvatarUrl, 256, 256, 0.75, 80_000);
    } catch (e) {
      console.warn('Erro ao comprimir avatar:', e);
    }
  }

  if (updated.customBannerUrl && (updated.customBannerUrl.startsWith('data:') || updated.customBannerUrl.length > 100_000)) {
    try {
      updated.customBannerUrl = await compressBase64Image(updated.customBannerUrl, 900, 450, 0.75, 200_000);
    } catch (e) {
      console.warn('Erro ao comprimir capa/banner:', e);
    }
  }

  // Sanitiza payload para o Firestore: NUNCA grava email no perfil público e remove cópia legada se existir
  const firestorePayload: Record<string, any> = {
    userId,
    customAvatarUrl: updated.customAvatarUrl || '',
    customBannerUrl: updated.customBannerUrl || '',
    isPublicList: true,
    publicUsername: updated.publicUsername || '',
    publicUsernameLower: finalNickClean,
    publicBio: updated.publicBio || '',
    honoraryTitle: updated.honoraryTitle || '',
    isDeveloperAdmin: isDevAdmin,
    featuredBadges: updated.featuredBadges || [],
    favoriteAnimeIds: updated.favoriteAnimeIds || [],
    following: updated.following || [],
    updatedAt: updated.updatedAt,
    cardTheme: updated.cardTheme || 'cyberpunk',
    archetype: updated.archetype || 'noble_heart',
    honorPillars: updated.honorPillars || [],
    quote: updated.quote || '',
    email: deleteField(),
  };

  if (updated.usernameLastChangedAt) {
    firestorePayload.usernameLastChangedAt = updated.usernameLastChangedAt;
  }

  // Verificação de segurança de tamanho do documento (limite do Firestore = 1MB)
  let payloadStr = JSON.stringify({ ...firestorePayload, email: undefined });
  if (payloadStr.length > 700_000) {
    console.warn(`Tamanho de payload elevado (${payloadStr.length} bytes), aplicando compressão intensiva...`);
    if (firestorePayload.customBannerUrl?.startsWith('data:image/')) {
      firestorePayload.customBannerUrl = await compressBase64Image(firestorePayload.customBannerUrl, 640, 320, 0.55, 120_000);
      updated.customBannerUrl = firestorePayload.customBannerUrl;
    }
    if (firestorePayload.customAvatarUrl?.startsWith('data:image/')) {
      firestorePayload.customAvatarUrl = await compressBase64Image(firestorePayload.customAvatarUrl, 180, 180, 0.55, 40_000);
      updated.customAvatarUrl = firestorePayload.customAvatarUrl;
    }
  }

  const path = `user_profiles/${userId}`;
  try {
    const docRef = doc(db, 'user_profiles', userId);
    const batch = writeBatch(db);
    batch.set(docRef, firestorePayload, { merge: true });

    // Só toca no índice usernames/{nick} quando o @nick mudou ou foi enviado explicitamente
    const nickChanged = finalNickClean !== previousNickClean;
    const shouldTouchUsernameIndex = Boolean(
      finalNickClean && finalNickClean.length >= 2 && (nickChanged || profileData.publicUsername !== undefined)
    );

    if (shouldTouchUsernameIndex) {
      const isReservedNick = finalNickClean === 'lanskyy' || finalNickClean === 'lansky';
      if (!isReservedNick || isDevAdmin) {
        const newNickRef = doc(db, 'usernames', finalNickClean);
        if (nickChanged) {
          batch.set(newNickRef, { userId, updatedAt: updated.updatedAt });
        } else {
          // Se o nick não mudou, só cria/atualiza o índice se não pertencer a outra conta
          const existingNickSnap = await getDoc(newNickRef).catch(() => null);
          const ownerId = existingNickSnap?.exists() ? existingNickSnap.data()?.userId : null;
          if (!ownerId || ownerId === userId || isDevAdmin) {
            batch.set(newNickRef, { userId, updatedAt: updated.updatedAt });
          }
        }
      }
    }

    if (nickChanged && previousNickClean && previousNickClean.length >= 2) {
      const oldNickRef = doc(db, 'usernames', previousNickClean);
      const oldNickSnap = await getDoc(oldNickRef).catch(() => null);
      if (oldNickSnap?.exists() && oldNickSnap.data()?.userId === userId) {
        batch.delete(oldNickRef);
      }
    }

    await batch.commit();
  } catch (error) {
    console.error('Erro ao persistir perfil no Firestore:', error);
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  // Só atualiza o cache local após confirmação real do Firestore (evita estado fantasma)
  try {
    localStorage.setItem(`${LOCAL_STORAGE_KEY_PREFIX}${userId}`, JSON.stringify(updated));
  } catch {}

  return updated;
};

/**
 * Retorna lista de IDs ou Nicks de usuários seguidos
 */
export const getFollowedUsers = (userId: string): string[] => {
  if (!userId) return [];
  try {
    const raw = localStorage.getItem(`${LOCAL_FOLLOWING_KEY_PREFIX}${userId}`);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (e) {
    console.warn('Erro ao ler seguidos:', e);
  }
  return [];
};

/**
 * Grava a lista de seguidos diretamente no documento user_profiles/{userId}
 * (sem regravar @nick nem recomprimir avatar/banner) e propaga erro real se falhar.
 */
const persistFollowingList = async (currentUserId: string, updated: string[]): Promise<void> => {
  if (!auth.currentUser) {
    throw new Error('Faça login para seguir outros usuários.');
  }
  if (!db) {
    throw new Error('Banco de dados indisponível no momento.');
  }
  if (updated.length > 1000) {
    throw new Error('Limite máximo de 1.000 contas seguidas atingido.');
  }

  const nowIso = new Date().toISOString();
  try {
    await setDoc(
      doc(db, 'user_profiles', currentUserId),
      {
        userId: currentUserId,
        following: updated,
        updatedAt: nowIso,
        email: deleteField(),
      },
      { merge: true }
    );
  } catch (e) {
    console.error('Erro ao persistir lista de seguidos no Firestore:', e);
    throw new Error('Não foi possível atualizar quem você segue agora. Verifique sua conexão e tente novamente.');
  }

  // Atualiza caches locais somente após confirmação do Firestore
  try {
    localStorage.setItem(`${LOCAL_FOLLOWING_KEY_PREFIX}${currentUserId}`, JSON.stringify(updated));
    const rawProfile = localStorage.getItem(`${LOCAL_STORAGE_KEY_PREFIX}${currentUserId}`);
    if (rawProfile) {
      const parsed = JSON.parse(rawProfile);
      parsed.following = updated;
      parsed.updatedAt = nowIso;
      localStorage.setItem(`${LOCAL_STORAGE_KEY_PREFIX}${currentUserId}`, JSON.stringify(parsed));
    }
  } catch {}
};

/**
 * Segue um usuário
 */
export const followUser = async (currentUserId: string, targetUserIdOrNick: string): Promise<string[]> => {
  if (!currentUserId || !targetUserIdOrNick) return [];
  const cleanTarget = targetUserIdOrNick.trim().toLowerCase().replace(/^@/, '');
  const current = getFollowedUsers(currentUserId);
  if (!current.includes(cleanTarget)) {
    const updated = [...current, cleanTarget];
    await persistFollowingList(currentUserId, updated);
    return updated;
  }
  return current;
};

/**
 * Deixa de seguir um usuário
 */
export const unfollowUser = async (currentUserId: string, targetUserIdOrNick: string): Promise<string[]> => {
  if (!currentUserId || !targetUserIdOrNick) return [];
  const cleanTarget = targetUserIdOrNick.trim().toLowerCase().replace(/^@/, '');
  const current = getFollowedUsers(currentUserId);
  const updated = current.filter((id) => id !== cleanTarget);
  await persistFollowingList(currentUserId, updated);
  return updated;
};

/**
 * Perfis em destaque da comunidade para descobrir e seguir
 * Ordenados por atividade recente diretamente no Firestore (máximo 10 exibidos)
 */
export const getCommunityPopularProfiles = async (currentUid?: string): Promise<UserProfile[]> => {
  try {
    if (db) {
      const colRef = collection(db, 'user_profiles');
      const snapshot = await getDocs(query(colRef, orderBy('updatedAt', 'desc'), limit(25)));
      if (!snapshot.empty) {
        const liveProfiles: UserProfile[] = [];
        snapshot.forEach((d) => {
          const data = d.data() as UserProfile;
          const uid = data.userId || d.id;
          if (currentUid && uid === currentUid) return;
          if (data.publicUsername) {
            const cleanCopy: UserProfile = { ...data, userId: uid };
            delete cleanCopy.email;
            liveProfiles.push(cleanCopy);
          }
        });
        return liveProfiles.slice(0, 10);
      }
    }
  } catch (e) {
    console.warn('Erro ao buscar perfis reais da comunidade do Firestore:', e);
  }

  return [];
};

/**
 * Verifica quais contas seguidas ainda existem no Firestore.
 * Só marca uma conta como removida quando o servidor confirma que ela NÃO existe
 * (nunca remove em falhas de rede/offline).
 */
export const resolveValidFollowedProfiles = async (
  followingIdentifiers: string[]
): Promise<{
  profiles: UserProfile[];
  validIdentifiers: string[];
  removedIdentifiers: string[];
}> => {
  if (!followingIdentifiers || followingIdentifiers.length === 0) {
    return { profiles: [], validIdentifiers: [], removedIdentifiers: [] };
  }

  const profiles: UserProfile[] = [];
  const validIdentifiers: string[] = [];
  const removedIdentifiers: string[] = [];
  const seenUids = new Set<string>();

  for (const rawId of followingIdentifiers) {
    const identifier = String(rawId || '').trim().toLowerCase().replace(/^@/, '');
    if (!identifier) continue;

    if (!db) {
      validIdentifiers.push(identifier);
      continue;
    }

    try {
      let found: UserProfile | null = null;
      let resolvedDefinitively = false;

      // 1. Checa documento direto em user_profiles/{rawId}
      const directSnap = await getDoc(doc(db, 'user_profiles', rawId.trim()));
      if (directSnap.exists()) {
        const data = directSnap.data() as UserProfile;
        const cleanCopy: UserProfile = { ...data, userId: data.userId || directSnap.id };
        delete cleanCopy.email;
        found = cleanCopy;
        resolvedDefinitively = true;
      } else if (rawId.trim() !== identifier) {
        const lowerSnap = await getDoc(doc(db, 'user_profiles', identifier));
        if (lowerSnap.exists()) {
          const data = lowerSnap.data() as UserProfile;
          const cleanCopy: UserProfile = { ...data, userId: data.userId || lowerSnap.id };
          delete cleanCopy.email;
          found = cleanCopy;
          resolvedDefinitively = true;
        }
      }

      // 2. Checa índice usernames/{cleanNick} -> user_profiles/{ownerId}
      if (!found) {
        const cleanNick = normalizeUsername(identifier);
        if (cleanNick.length >= 2) {
          const nickSnap = await getDoc(doc(db, 'usernames', cleanNick));
          if (nickSnap.exists()) {
            const ownerId = (nickSnap.data() as { userId?: string }).userId;
            if (ownerId) {
              const ownerSnap = await getDoc(doc(db, 'user_profiles', ownerId));
              if (ownerSnap.exists()) {
                const data = ownerSnap.data() as UserProfile;
                const cleanCopy: UserProfile = { ...data, userId: data.userId || ownerSnap.id };
                delete cleanCopy.email;
                found = cleanCopy;
              }
            }
            resolvedDefinitively = true;
          } else {
            // 3. Fallback indexado por publicUsernameLower
            const fallbackSnap = await getDocs(
              query(collection(db, 'user_profiles'), where('publicUsernameLower', '==', cleanNick), limit(1))
            );
            if (!fallbackSnap.empty) {
              const docSnap = fallbackSnap.docs[0];
              const data = docSnap.data() as UserProfile;
              const cleanCopy: UserProfile = { ...data, userId: data.userId || docSnap.id };
              delete cleanCopy.email;
              found = cleanCopy;
            }
            resolvedDefinitively = true;
          }
        } else {
          resolvedDefinitively = true;
        }
      }

      if (found) {
        validIdentifiers.push(identifier);
        if (!seenUids.has(found.userId)) {
          seenUids.add(found.userId);
          profiles.push(found);
        }
      } else if (resolvedDefinitively) {
        removedIdentifiers.push(identifier);
      } else {
        validIdentifiers.push(identifier);
      }
    } catch (e) {
      // Falha de rede/offline: mantém identificador para não remover amigos reais por engano
      console.warn(`Aviso ao verificar perfil seguido [${identifier}]:`, e);
      validIdentifiers.push(identifier);
    }
  }

  return { profiles, validIdentifiers, removedIdentifiers };
};

/**
 * Persiste uma lista de seguidos já limpa (sem contas excluídas)
 */
export const pruneFollowingList = async (
  currentUserId: string,
  validIdentifiers: string[]
): Promise<void> => {
  if (!currentUserId) return;
  await persistFollowingList(currentUserId, validIdentifiers);
};

/**
 * Busca os perfis completos das pessoas que o usuário segue
 */
export const getFollowedUserProfiles = async (followingIdentifiers: string[]): Promise<UserProfile[]> => {
  const { profiles } = await resolveValidFollowedProfiles(followingIdentifiers);
  return profiles;
};

/**
 * Busca os perfis que seguem o usuário especificado via consulta indexada array-contains-any
 */
export const getFollowerProfiles = async (targetUserId: string, targetUsername?: string): Promise<UserProfile[]> => {
  if (!targetUserId && !targetUsername) return [];
  const results: UserProfile[] = [];
  const cleanNick = normalizeUsername(targetUsername || '');
  const cleanUid = (targetUserId || '').trim().toLowerCase();
  const identifiers = Array.from(new Set([cleanUid, cleanNick].filter(Boolean)));
  if (identifiers.length === 0) return [];

  try {
    if (db) {
      const colRef = collection(db, 'user_profiles');
      const snapshot = await getDocs(
        query(colRef, where('following', 'array-contains-any', identifiers), limit(50))
      );
      if (!snapshot.empty) {
        snapshot.forEach((d) => {
          const data = d.data() as UserProfile;
          const uid = data.userId || d.id;
          if (uid === targetUserId) return;
          const cleanCopy: UserProfile = { ...data, userId: uid };
          delete cleanCopy.email;
          results.push(cleanCopy);
        });
      }
    }
  } catch (e) {
    console.warn('Erro ao buscar seguidores no Firestore:', e);
  }

  return results;
};

/**
 * Remove permanentemente o perfil do usuário e libera sua reserva de @nick
 */
export const deleteUserProfile = async (userId: string): Promise<void> => {
  const existing = await getUserProfile(userId).catch(() => null);
  localStorage.removeItem(`${LOCAL_STORAGE_KEY_PREFIX}${userId}`);
  localStorage.removeItem(`${LOCAL_FOLLOWING_KEY_PREFIX}${userId}`);
  const path = `user_profiles/${userId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'user_profiles', userId));

    const cleanNick = normalizeUsername(existing?.publicUsername || '');
    if (cleanNick && cleanNick.length >= 2) {
      const nickRef = doc(db, 'usernames', cleanNick);
      const nickSnap = await getDoc(nickRef).catch(() => null);
      if (nickSnap?.exists() && nickSnap.data()?.userId === userId) {
        batch.delete(nickRef);
      }
    }

    await batch.commit();
  } catch (error) {
    console.error('Erro ao excluir perfil do Firestore:', error);
    handleFirestoreError(error, OperationType.DELETE, path);
  }
};

