import React, { useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import {
  Crown,
  Share2,
  Tv,
  Film,
  Clock,
  Star,
  ChevronRight,
  Plus,
  MessageSquare,
  Users,
  Swords,
  Search,
  Heart,
  ShieldCheck,
  UserPlus,
  UserCheck,
  ArrowRight,
  ArrowLeft,
  Info,
  Trash2,
  RefreshCw,
  Feather,
  AlertTriangle,
  X,
  Grid3x3,
  Camera,
  Image as ImageIcon,
  Sparkles,
} from 'lucide-react';
import { STATUS_CONFIG, type Anime, type AnimeStatus } from '../../types';
import { useBackLayer } from '../../hooks/useBackNavigation';
import { useSwipeToClose } from '../../hooks/useSwipeToClose';
import type { UserProfile } from '../../services/profileService';
import {
  calculateUserAchievements,
} from '../../services/achievementService';
import { getAnimeWatchMetrics } from '../../services/mediaMetricsService';
import {
  followUser,
  unfollowUser,
  getFollowedUsers,
  getFollowedUserProfiles,
  resolveValidFollowedProfiles,
  pruneFollowingList,
  getFollowerProfiles,
  searchUserProfilesByQuery,
  getUserProfileByUsername,
  getUserProfile,
  getCommunityPopularProfiles,
  isDeveloperEmail,
} from '../../services/profileService';
import { getPublicUserAnimes } from '../../services/animeService';
import { HexBadge, type BadgeTone } from './HexBadge';
import { Top5Podium } from './Top5Podium';
import { EditTop5Modal } from './EditTop5Modal';
import { EditProfileModal } from './EditProfileModal';
import { AvatarFrameOverlay } from './AvatarFrameOverlay';
import { BadgesShowcaseModal } from './BadgesShowcaseModal';
import { WriteReviewModal } from './WriteReviewModal';
import { CollectionVersusModal } from '../social/CollectionVersusModal';
import { CollectionAnimeModal } from './CollectionAnimeModal';
import { StatsView } from '../StatsView';
import { prefetchUserCollectionMetadata } from '../../services/animeMetadataService';
import {
  type CommunityReview,
  deleteCommunityReview,
  getRecentReviews,
  getUserReviews,
  getReviewsByUserIds,
  toggleReviewLike,
  translateReviewOnDemand,
  getCachedReviewTranslation,
} from '../../services/communityService';
import { auth } from '../../lib/firebase';
import { copyToClipboard } from '../../lib/clipboard';

const BIO_SIZE_TIERS = [
  'text-[12px] leading-[15px]',
  'text-[11px] leading-[13.5px]',
  'text-[10px] leading-[12px]',
  'text-[9.5px] leading-[11px]',
  'text-[9px] leading-[10.5px]',
  'text-[8.5px] leading-[10px]',
  'text-[8px] leading-[9.5px]',
  'text-[7.5px] leading-[9px]',
] as const;

export interface OtakuProfileViewProps {
  profile: UserProfile | null;
  animes: Anime[];
  isOwner: boolean;
  currentUserId?: string;
  myAnimes?: Anime[];
  reviews: CommunityReview[];
  onOpenAnimeDetail?: (anime: Anime) => void;
  onUpdateProfile?: (updated: Partial<UserProfile>) => Promise<void>;
  onReviewCreated?: (review: CommunityReview) => void;
  onReviewDeleted?: (reviewId: string) => void;
  onOpenStatsDetail?: () => void;
  onOpenPublicProfile?: (usernameOrId: string) => void;
  onAddAnimeFromFriend?: (prefill: Partial<Anime>) => void;
  onOpenEditProfile?: () => void;
  onOpenSocialCard?: () => void;
}

export const OtakuProfileView: React.FC<OtakuProfileViewProps> = ({
  profile,
  animes,
  isOwner,
  currentUserId,
  myAnimes = [],
  reviews,
  onOpenAnimeDetail,
  onUpdateProfile,
  onReviewCreated,
  onReviewDeleted,
  onOpenStatsDetail,
  onOpenPublicProfile,
  onAddAnimeFromFriend,
  onOpenEditProfile,
  onOpenSocialCard,
}) => {
  // Nova ordem das abas: 1º Top 5 & Coleção ('collection' — padrão) | 2º Feed ('feed') | 3º Minhas Resenhas ('reviews') | 4º Amigos ('friends')
  const [profileSectionTab, setProfileSectionTab] = useState<'collection' | 'feed' | 'reviews' | 'friends'>('collection');

  // Estado de Visita a Perfil de Amigo / Terceiro
  const [visitedProfile, setVisitedProfile] = useState<UserProfile | null>(null);
  const [visitedAnimes, setVisitedAnimes] = useState<Anime[]>([]);
  const [isLoadingVisited, setIsLoadingVisited] = useState(false);
  const [visitedError, setVisitedError] = useState<string | null>(null);
  const visitReturnTabRef = useRef<'friends' | 'feed'>('friends');
  const visitReturnScrollYRef = useRef<number>(0);

  // Amigos / Conexões (Central Social Flutuante no Preto Profundo)
  const [friendsViewMode, setFriendsViewMode] = useState<'hub' | 'following_list' | 'followers_list'>('hub');
  const [followingList, setFollowingList] = useState<string[]>(() => {
    return currentUserId ? getFollowedUsers(currentUserId) : [];
  });
  const [isTogglingFollow, setIsTogglingFollow] = useState(false);
  const [followError, setFollowError] = useState<string | null>(null);
  const syncedCloudFollowUidRef = useRef<string | null>(null);
  const prunedFollowKeyRef = useRef<string>('');
  const [followedProfiles, setFollowedProfiles] = useState<UserProfile[]>([]);
  const [isLoadingFollowed, setIsLoadingFollowed] = useState(false);
  const [followerProfiles, setFollowerProfiles] = useState<UserProfile[]>([]);
  const [isLoadingFollowers, setIsLoadingFollowers] = useState(false);
  const [popularMembers, setPopularMembers] = useState<UserProfile[]>([]);
  const [memberSearchQuery, setMemberSearchQuery] = useState('');
  const [isSearchingMember, setIsSearchingMember] = useState(false);
  const [searchResults, setSearchResults] = useState<UserProfile[] | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  // Modais
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [isEditTop5Open, setIsEditTop5Open] = useState(false);
  const [isBadgesModalOpen, setIsBadgesModalOpen] = useState(false);
  const [isFriendStatsOpen, setIsFriendStatsOpen] = useState(false);
  const [isWriteReviewOpen, setIsWriteReviewOpen] = useState(false);
  const [isVersusModalOpen, setIsVersusModalOpen] = useState(false);
  const [isShareMenuOpen, setIsShareMenuOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [selectedCollectionAnime, setSelectedCollectionAnime] = useState<Anime | null>(null);

  // Resenhas reais salvas do perfil em exibição (sem corte de 20 itens!)
  const [profileUserReviews, setProfileUserReviews] = useState<CommunityReview[]>([]);
  const [isLoadingProfileReviews, setIsLoadingProfileReviews] = useState(false);

  // Feed & Resenhas (WAnime + AniList + MAL + filtro de Amigos)
  const [currentReviews, setCurrentReviews] = useState<CommunityReview[]>(reviews);
  const [feedSubFilter, setFeedSubFilter] = useState<'general' | 'friends'>('general');
  const [selectedFriendUid, setSelectedFriendUid] = useState<string | null>(null);
  const [friendsFeedReviews, setFriendsFeedReviews] = useState<CommunityReview[]>([]);
  const [isLoadingFriendsFeed, setIsLoadingFriendsFeed] = useState(false);
  const [isRefreshingFeed, setIsRefreshingFeed] = useState(false);
  const [reviewToDelete, setReviewToDelete] = useState<CommunityReview | null>(null);
  const [isDeletingReview, setIsDeletingReview] = useState(false);
  const [selectedFullReview, setSelectedFullReview] = useState<CommunityReview | null>(null);
  const [revealedSpoilers, setRevealedSpoilers] = useState<Record<string, boolean>>({});
  const [likedReviews, setLikedReviews] = useState<Record<string, boolean>>({});
  const [reviewLikesCount, setReviewLikesCount] = useState<Record<string, number>>({});
  const [likingReviewIds, setLikingReviewIds] = useState<Set<string>>(new Set());
  const [feedError, setFeedError] = useState<string | null>(null);
  const [deleteReviewError, setDeleteReviewError] = useState<string | null>(null);
  const [translatedContents, setTranslatedContents] = useState<Record<string, string>>({});
  const [translatingIds, setTranslatingIds] = useState<Record<string, boolean>>({});
  const reviewCardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    setCurrentReviews(reviews);
    setLikedReviews({});
    setReviewLikesCount({});
  }, [reviews]);

  const effectiveUserId = auth.currentUser?.uid || currentUserId || profile?.userId;
  const effectiveUsername = (profile?.publicUsername || '').toLowerCase().replace(/^@/, '');

  // Sincroniza seguidores vindos do perfil na nuvem com o cache local uma vez por sessão/usuário
  useEffect(() => {
    const activeUid = currentUserId || effectiveUserId;
    if (!activeUid) return;
    const localFollowed = getFollowedUsers(activeUid);
    const cloudFollowed = Array.isArray(profile?.following)
      ? profile.following.map((x) => String(x).trim().toLowerCase().replace(/^@/, '')).filter(Boolean)
      : [];

    if (syncedCloudFollowUidRef.current !== activeUid && cloudFollowed.length > 0) {
      syncedCloudFollowUidRef.current = activeUid;
      const merged = Array.from(new Set([...localFollowed, ...cloudFollowed]));
      try {
        localStorage.setItem(`wanime_following_${activeUid}`, JSON.stringify(merged));
      } catch {
        // Ignora erro de armazenamento local
      }
      setFollowingList(merged);
    } else if (followingList.length === 0 && localFollowed.length > 0) {
      setFollowingList(localFollowed);
    }
  }, [currentUserId, effectiveUserId, profile?.following]);

  const checkIsMyReview = useCallback(
    (rev: CommunityReview) => {
      if (effectiveUserId && rev.userId === effectiveUserId) return true;
      if (effectiveUsername && rev.userNick && rev.userNick.toLowerCase().replace(/^@/, '') === effectiveUsername) return true;
      if (effectiveUsername && rev.userDisplayName?.toLowerCase() === effectiveUsername) return true;
      return false;
    },
    [effectiveUserId, effectiveUsername]
  );

  const displayedFeedReviews = useMemo(() => {
    return feedSubFilter === 'friends' ? friendsFeedReviews : currentReviews;
  }, [feedSubFilter, friendsFeedReviews, currentReviews]);

  const handleConfirmDeleteReview = async () => {
    if (!reviewToDelete) return;
    setDeleteReviewError(null);
    setIsDeletingReview(true);
    try {
      const deletedId = reviewToDelete.id;
      await deleteCommunityReview(deletedId);
      setCurrentReviews((prev) => prev.filter((r) => r.id !== deletedId));
      setProfileUserReviews((prev) => prev.filter((r) => r.id !== deletedId));
      setFriendsFeedReviews((prev) => prev.filter((r) => r.id !== deletedId));
      if (selectedFullReviewRef.current?.id === deletedId) {
        setSelectedFullReview(null);
      }
      if (onReviewDeleted) {
        onReviewDeleted(deletedId);
      }
      setReviewToDelete(null);
    } catch (err: any) {
      console.error('Erro ao excluir resenha:', err);
      setDeleteReviewError(err?.message || 'Não foi possível excluir a resenha agora.');
    } finally {
      setIsDeletingReview(false);
    }
  };

  const loadFriendsFeedReviews = useCallback(async (targetFriendUid: string | null) => {
    setFeedError(null);
    setIsLoadingFriendsFeed(true);
    try {
      if (targetFriendUid) {
        const list = await getUserReviews(targetFriendUid);
        setFriendsFeedReviews(list);
      } else {
        const uids = followedProfiles.map((p) => p.userId).filter(Boolean);
        if (uids.length === 0) {
          setFriendsFeedReviews([]);
        } else {
          const list = await getReviewsByUserIds(uids);
          setFriendsFeedReviews(list);
        }
      }
    } catch (err: any) {
      console.warn('Erro ao carregar resenhas dos amigos:', err);
      setFeedError('Não foi possível carregar as resenhas dos seus amigos agora.');
    } finally {
      setIsLoadingFriendsFeed(false);
    }
  }, [followedProfiles]);

  const handleRefreshFeed = async () => {
    setFeedError(null);
    setIsRefreshingFeed(true);
    try {
      if (feedSubFilter === 'friends') {
        await loadFriendsFeedReviews(selectedFriendUid);
      } else {
        const fresh = await getRecentReviews(undefined, true);
        setCurrentReviews(fresh);
        setLikedReviews({});
        setReviewLikesCount({});
      }
    } catch (err: any) {
      console.warn('Erro ao atualizar feed:', err);
      setFeedError('Não foi possível atualizar as resenhas agora. Tente novamente.');
    } finally {
      setIsRefreshingFeed(false);
    }
  };

  const formatTimeAgo = (dateStr: string) => {
    try {
      const date = new Date(dateStr);
      const now = new Date();
      const diffMs = now.getTime() - date.getTime();
      const diffMinutes = Math.floor(diffMs / (1000 * 60));
      if (diffMinutes < 1) return 'agora';
      if (diffMinutes < 60) return `há ${diffMinutes}m`;
      const diffHours = Math.floor(diffMinutes / 60);
      if (diffHours < 24) return `há ${diffHours}h`;
      const diffDays = Math.floor(diffHours / 24);
      if (diffDays < 7) return `há ${diffDays}d`;
      return date.toLocaleDateString('pt-BR');
    } catch {
      return 'recente';
    }
  };

  const toggleSpoiler = (reviewId: string) => {
    setRevealedSpoilers((prev) => ({ ...prev, [reviewId]: !prev[reviewId] }));
  };

  // Dispara tradução sob demanda apenas para resenhas externas (AniList/MAL) que ficam visíveis
  const requestReviewTranslation = useCallback((rev: CommunityReview) => {
    if (rev.source !== 'anilist' && rev.source !== 'mal') return;
    if (translatedContents[rev.id] || translatingIds[rev.id]) return;

    const cached = getCachedReviewTranslation(rev.id);
    if (cached) {
      setTranslatedContents((prev) => (prev[rev.id] ? prev : { ...prev, [rev.id]: cached }));
      return;
    }

    setTranslatingIds((prev) => ({ ...prev, [rev.id]: true }));
    translateReviewOnDemand(rev.id, rev.content)
      .then((pt) => {
        setTranslatedContents((prev) => ({ ...prev, [rev.id]: pt }));
      })
      .finally(() => {
        setTranslatingIds((prev) => {
          const next = { ...prev };
          delete next[rev.id];
          return next;
        });
      });
  }, [translatedContents, translatingIds]);

  useEffect(() => {
    if (profileSectionTab !== 'feed') return;
    const externalReviews = displayedFeedReviews.filter(
      (r) => r.source === 'anilist' || r.source === 'mal'
    );
    if (externalReviews.length === 0) return;

    if (typeof IntersectionObserver === 'undefined') {
      externalReviews.slice(0, 3).forEach(requestReviewTranslation);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const id = (entry.target as HTMLElement).dataset.reviewId;
          const targetRev = externalReviews.find((r) => r.id === id);
          if (targetRev) {
            requestReviewTranslation(targetRev);
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: '120px' }
    );

    externalReviews.forEach((rev) => {
      const el = reviewCardRefs.current[rev.id];
      if (el && !translatedContents[rev.id]) {
        observer.observe(el);
      }
    });

    return () => observer.disconnect();
  }, [profileSectionTab, displayedFeedReviews, requestReviewTranslation, translatedContents]);

  useEffect(() => {
    if (selectedFullReview && (selectedFullReview.source === 'anilist' || selectedFullReview.source === 'mal')) {
      requestReviewTranslation(selectedFullReview);
    }
  }, [selectedFullReview, requestReviewTranslation]);

  const handleToggleLike = async (rev: CommunityReview) => {
    if (rev.source === 'anilist' || rev.source === 'mal') return;
    if (!auth.currentUser) {
      setFeedError('Faça login para curtir resenhas da comunidade.');
      return;
    }
    if (likingReviewIds.has(rev.id)) return;

    const uid = auth.currentUser.uid;
    const prevLiked = likedReviews[rev.id] !== undefined
      ? likedReviews[rev.id]
      : Boolean(rev.likedBy?.includes(uid));
    const prevCount = reviewLikesCount[rev.id] ?? (rev.likesCount || 0);
    const nextLiked = !prevLiked;
    const nextCount = prevLiked ? Math.max(0, prevCount - 1) : prevCount + 1;

    setFeedError(null);
    setLikingReviewIds((prev) => new Set(prev).add(rev.id));
    setLikedReviews((prev) => ({ ...prev, [rev.id]: nextLiked }));
    setReviewLikesCount((prev) => ({ ...prev, [rev.id]: nextCount }));

    try {
      const res = await toggleReviewLike(rev.id);
      setLikedReviews((prev) => ({ ...prev, [rev.id]: res.liked }));
      setReviewLikesCount((prev) => ({ ...prev, [rev.id]: res.likesCount }));
      setCurrentReviews((prev) =>
        prev.map((item) =>
          item.id === rev.id
            ? { ...item, likesCount: res.likesCount, likedBy: res.likedBy }
            : item
        )
      );
      setProfileUserReviews((prev) =>
        prev.map((item) =>
          item.id === rev.id
            ? { ...item, likesCount: res.likesCount, likedBy: res.likedBy }
            : item
        )
      );
      setFriendsFeedReviews((prev) =>
        prev.map((item) =>
          item.id === rev.id
            ? { ...item, likesCount: res.likesCount, likedBy: res.likedBy }
            : item
        )
      );
      setSelectedFullReview((prev) =>
        prev && prev.id === rev.id
          ? { ...prev, likesCount: res.likesCount, likedBy: res.likedBy }
          : prev
      );
    } catch (err: any) {
      setLikedReviews((prev) => ({ ...prev, [rev.id]: prevLiked }));
      setReviewLikesCount((prev) => ({ ...prev, [rev.id]: prevCount }));
      setFeedError(err?.message || 'Não foi possível atualizar sua curtida agora.');
    } finally {
      setLikingReviewIds((prev) => {
        const next = new Set(prev);
        next.delete(rev.id);
        return next;
      });
    }
  };

  // Pré-carrega metadados silenciosamente em segundo plano a partir das APIs
  useEffect(() => {
    if (animes && animes.length > 0) {
      prefetchUserCollectionMetadata(animes);
    }
  }, [animes]);

  const handleOpenAnimeInfo = useCallback((targetAnime: Anime) => {
    setSelectedCollectionAnime(targetAnime);
  }, []);

  // Filtro por nome na aba Coleção
  const [collectionSearch, setCollectionSearch] = useState('');

  // Carrega lista de perfis seguidos e remove automaticamente contas confirmadas como excluídas
  const loadFollowedProfiles = useCallback(async () => {
    if (!followingList || followingList.length === 0) {
      setFollowedProfiles([]);
      return;
    }
    setIsLoadingFollowed(true);
    try {
      const { profiles, validIdentifiers, removedIdentifiers } = await resolveValidFollowedProfiles(followingList);
      setFollowedProfiles(profiles);
      const activeUid = auth.currentUser?.uid || currentUserId;
      if (isOwner && activeUid && removedIdentifiers.length > 0) {
        setFollowingList(validIdentifiers);
        await pruneFollowingList(activeUid, validIdentifiers);
      }
    } catch (e) {
      console.warn('Erro ao carregar perfis seguidos:', e);
    } finally {
      setIsLoadingFollowed(false);
    }
  }, [followingList, isOwner, currentUserId]);

  // Ao abrir o próprio perfil, limpa automaticamente contas excluídas da contagem de "Seguindo"
  useEffect(() => {
    const activeUid = auth.currentUser?.uid || currentUserId;
    if (!isOwner || !activeUid || followingList.length === 0) return;
    const key = `${activeUid}|${followingList.join(',')}`;
    if (prunedFollowKeyRef.current === key) return;
    prunedFollowKeyRef.current = key;

    let cancelled = false;
    resolveValidFollowedProfiles(followingList)
      .then(async ({ profiles, validIdentifiers, removedIdentifiers }) => {
        if (cancelled) return;
        setFollowedProfiles(profiles);
        if (removedIdentifiers.length > 0) {
          prunedFollowKeyRef.current = `${activeUid}|${validIdentifiers.join(',')}`;
          setFollowingList(validIdentifiers);
          await pruneFollowingList(activeUid, validIdentifiers);
        }
      })
      .catch((e) => {
        console.warn('Aviso ao sincronizar lista de seguidos:', e);
      });

    return () => {
      cancelled = true;
    };
  }, [isOwner, currentUserId, followingList]);

  // Carrega lista de seguidores
  const loadFollowerProfilesList = useCallback(async () => {
    const targetUid = effectiveUserId;
    const targetNick = profile?.publicUsername;
    if (!targetUid && !targetNick) {
      setFollowerProfiles([]);
      return;
    }
    setIsLoadingFollowers(true);
    try {
      const followers = await getFollowerProfiles(targetUid || '', targetNick || '');
      setFollowerProfiles(followers);
    } catch (e) {
      console.warn('Erro ao carregar seguidores:', e);
    } finally {
      setIsLoadingFollowers(false);
    }
  }, [effectiveUserId, profile?.publicUsername]);

  // Carrega dados sociais ao abrir aba de amigos ou quando a lista de seguidos mudar
  useEffect(() => {
    getCommunityPopularProfiles().then(setPopularMembers).catch(console.warn);
  }, []);

  useEffect(() => {
    if (profileSectionTab === 'friends' || profileSectionTab === 'feed') {
      loadFollowedProfiles();
      if (profileSectionTab === 'friends') {
        loadFollowerProfilesList();
      }
    }
  }, [profileSectionTab, loadFollowedProfiles, loadFollowerProfilesList]);

  // Seguir ou deixar de seguir a partir de qualquer card de amigo/seguidor
  const handleToggleFollowUser = async (targetUserIdOrNick: string) => {
    if (!currentUserId || !targetUserIdOrNick) return;
    const target = targetUserIdOrNick.trim().toLowerCase().replace(/^@/, '');
    const isCurrentlyFollowing = followingList.includes(target);
    setFollowError(null);
    try {
      if (isCurrentlyFollowing) {
        const updated = await unfollowUser(currentUserId, target);
        setFollowingList(updated);
      } else {
        const updated = await followUser(currentUserId, target);
        setFollowingList(updated);
      }
    } catch (err: any) {
      setFollowError(err?.message || 'Não foi possível atualizar quem você segue agora.');
      setTimeout(() => setFollowError(null), 4500);
    }
  };

  // Perfil e animes atualmente em exibição (Meu perfil ou Perfil Visitado)
  const isVisiting = Boolean(visitedProfile);
  const currentDisplayedProfile = visitedProfile || profile;
  const currentDisplayedAnimes = visitedProfile ? visitedAnimes : animes;
  const effectiveIsOwner = isOwner && !isVisiting;

  // Carrega TODAS as resenhas salvas no Firestore para o perfil em exibição (sem limite de 20)
  const displayedUserUid = visitedProfile?.userId || effectiveUserId || '';
  useEffect(() => {
    if (!displayedUserUid) {
      setProfileUserReviews([]);
      return;
    }
    let cancelled = false;
    setIsLoadingProfileReviews(true);
    getUserReviews(displayedUserUid)
      .then((list) => {
        if (!cancelled) setProfileUserReviews(list);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingProfileReviews(false);
      });
    return () => {
      cancelled = true;
    };
  }, [displayedUserUid]);

  // Quando o usuário entra em Feed → Amigos ou troca o amigo selecionado, busca resenhas reais no Firestore
  useEffect(() => {
    if (profileSectionTab === 'feed' && feedSubFilter === 'friends') {
      loadFriendsFeedReviews(selectedFriendUid);
    }
  }, [profileSectionTab, feedSubFilter, selectedFriendUid, loadFriendsFeedReviews]);

  const displayedBio =
    currentDisplayedProfile?.publicBio ||
    'Animes, boas histórias e grandes emoções. Esse é o meu mundo.';
  const bioBoxRef = useRef<HTMLDivElement>(null);
  const [bioSizeTier, setBioSizeTier] = useState(0);

  // Reinicia medição da bio ao trocar de perfil ou texto
  useLayoutEffect(() => {
    setBioSizeTier(0);
  }, [displayedBio, visitedProfile?.userId]);

  // Reajusta ao redimensionar largura do container
  useEffect(() => {
    const el = bioBoxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let lastWidth = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (Math.abs(el.clientWidth - lastWidth) > 2) {
        lastWidth = el.clientWidth;
        setBioSizeTier(0);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Diminui suavemente a fonte da bio até caber integralmente sem corte nem rolagem
  useLayoutEffect(() => {
    const el = bioBoxRef.current;
    if (!el) return;
    if (
      el.clientHeight > 0 &&
      el.scrollHeight > el.clientHeight + 1 &&
      bioSizeTier < BIO_SIZE_TIERS.length - 1
    ) {
      setBioSizeTier((prev) => prev + 1);
    }
  }, [bioSizeTier, displayedBio]);

  // Verificação estrita de Desenvolvedor / Admin (exclusivamente e-mail verificado lanskyy93@gmail.com)
  const isDevAdmin = useMemo(() => {
    if (effectiveIsOwner) {
      return isDeveloperEmail(auth.currentUser?.email) && auth.currentUser?.emailVerified === true;
    }
    return Boolean(currentDisplayedProfile?.isDeveloperAdmin);
  }, [currentDisplayedProfile?.isDeveloperAdmin, effectiveIsOwner]);

  // Abertura unificada do modal de edição
  const handleOpenEdit = () => {
    if (onOpenEditProfile) {
      onOpenEditProfile();
    } else {
      setIsEditProfileOpen(true);
    }
  };

  const scrollToTop = useCallback(() => {
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: 'auto' });
    });
  }, []);

  const visitedProfileRef = useRef<UserProfile | null>(null);
  const selectedFullReviewRef = useRef<CommunityReview | null>(null);
  useEffect(() => {
    visitedProfileRef.current = visitedProfile;
  }, [visitedProfile]);
  useEffect(() => {
    selectedFullReviewRef.current = selectedFullReview;
  }, [selectedFullReview]);

  const closeVisitedProfileState = useCallback(() => {
    const targetScrollY = visitReturnScrollYRef.current;
    setIsFriendStatsOpen(false);
    setVisitedProfile(null);
    setVisitedAnimes([]);
    setVisitedError(null);
    setProfileSectionTab(visitReturnTabRef.current);
    if (typeof window !== 'undefined') {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          window.scrollTo({ top: targetScrollY, behavior: 'auto' });
        });
      });
    }
  }, []);

  const openFullReview = useCallback((rev: CommunityReview) => {
    setSelectedFullReview(rev);
  }, []);

  const closeFullReview = useCallback(() => {
    setSelectedFullReview(null);
  }, []);

  // Camadas registradas na pilha global de "Voltar" (ordem: perfil visitado -> resenha completa -> confirmar exclusão)
  useBackLayer(Boolean(visitedProfile), closeVisitedProfileState);
  useBackLayer(isFriendStatsOpen, () => {
    setIsFriendStatsOpen(false);
    scrollToTop();
  });
  useBackLayer(Boolean(selectedFullReview), closeFullReview);
  useBackLayer(Boolean(reviewToDelete), () => {
    setDeleteReviewError(null);
    setReviewToDelete(null);
  });
  useBackLayer(isShareMenuOpen, () => setIsShareMenuOpen(false));
  const closeShareMenu = useCallback(() => setIsShareMenuOpen(false), []);
  const {
    sheetStyle: shareSheetStyle,
    backdropStyle: shareBackdropStyle,
    dragHandleProps: shareDragHandleProps,
  } = useSwipeToClose({
    isOpen: isShareMenuOpen,
    onClose: closeShareMenu,
  });

  // Visitar perfil de outro usuário (memoriza a origem: 'friends' ou 'feed')
  const handleVisitUser = async (
    targetUsernameOrId: string,
    origin: 'friends' | 'feed' = 'friends'
  ) => {
    if (!targetUsernameOrId) return;
    const rawTarget = targetUsernameOrId.trim();
    const clean = rawTarget.toLowerCase().replace(/^@/, '');
    const myNick = (profile?.publicUsername || '').trim().toLowerCase().replace(/^@/, '');

    // Se for o próprio usuário, apenas volta ao perfil próprio no topo
    if (rawTarget === currentUserId || clean === myNick || clean === (currentUserId || '').toLowerCase()) {
      setVisitedProfile(null);
      setVisitedAnimes([]);
      setProfileSectionTab('collection');
      scrollToTop();
      return;
    }

    const scrollYBeforeVisit = typeof window !== 'undefined' ? window.scrollY : 0;
    setIsLoadingVisited(true);
    setVisitedError(null);
    try {
      // 1. Chave primária obrigatória: tenta carregar diretamente por userId único
      let targetProf = await getUserProfile(rawTarget);

      // 2. Se não encontrar pelo UID, busca por username como fallback
      if (!targetProf) {
        targetProf = await getUserProfileByUsername(clean);
      }
      if (!targetProf && rawTarget !== clean) {
        targetProf = await getUserProfile(clean);
      }

      if (targetProf) {
        const wasVisiting = Boolean(visitedProfileRef.current);
        if (!wasVisiting) {
          visitReturnScrollYRef.current = scrollYBeforeVisit;
          visitReturnTabRef.current = origin;
        }
        setVisitedProfile(targetProf);
        const animesData = await getPublicUserAnimes(targetProf.userId || rawTarget);
        setVisitedAnimes(animesData);
        setProfileSectionTab('collection');
        scrollToTop();
      } else {
        setVisitedError(`Nenhum perfil público encontrado para "${rawTarget}".`);
      }
    } catch (err) {
      console.error('Erro ao buscar perfil do usuário:', err);
      setVisitedError('Não foi possível carregar os dados deste usuário.');
    } finally {
      setIsLoadingVisited(false);
    }
  };

  const handleReturnToMyProfile = () => {
    closeVisitedProfileState();
  };

  // Executa busca global flexível por nicks parecidos
  const handleExecuteSearch = async () => {
    const q = memberSearchQuery.trim();
    if (!q) {
      setSearchResults(null);
      setHasSearched(false);
      return;
    }
    setIsSearchingMember(true);
    setVisitedError(null);
    try {
      const results = await searchUserProfilesByQuery(q, effectiveUserId);
      setSearchResults(results);
      setHasSearched(true);
    } catch (err) {
      console.warn('Erro ao pesquisar membros:', err);
      setVisitedError('Erro ao consultar membros na rede.');
    } finally {
      setIsSearchingMember(false);
    }
  };

  const handleClearSearch = () => {
    setMemberSearchQuery('');
    setSearchResults(null);
    setHasSearched(false);
    setVisitedError(null);
  };

  // Seguir / Deixar de seguir
  const isFollowingCurrent = useMemo(() => {
    if (!currentDisplayedProfile) return false;
    const targetNick = (currentDisplayedProfile.publicUsername || '').trim().toLowerCase().replace(/^@/, '');
    const targetUid = (currentDisplayedProfile.userId || '').trim().toLowerCase();
    return Boolean(
      (targetNick && followingList.includes(targetNick)) ||
      (targetUid && followingList.includes(targetUid))
    );
  }, [followingList, currentDisplayedProfile]);

  const handleToggleFollow = async () => {
    const activeUid = currentUserId || effectiveUserId;
    if (!activeUid || !currentDisplayedProfile || isTogglingFollow) return;
    const targetNick = (currentDisplayedProfile.publicUsername || '').trim().toLowerCase().replace(/^@/, '');
    const targetUid = (currentDisplayedProfile.userId || '').trim().toLowerCase();
    const primaryTarget = targetNick || targetUid;
    if (!primaryTarget) return;

    setIsTogglingFollow(true);
    setFollowError(null);
    try {
      if (isFollowingCurrent) {
        let updated = followingList;
        if (targetNick && followingList.includes(targetNick)) {
          updated = await unfollowUser(activeUid, targetNick);
        }
        if (targetUid && updated.includes(targetUid)) {
          updated = await unfollowUser(activeUid, targetUid);
        }
        setFollowingList(updated);
      } else {
        const updated = await followUser(activeUid, primaryTarget);
        setFollowingList(updated);
      }
    } catch (err: any) {
      setFollowError(err?.message || 'Não foi possível atualizar quem você segue agora.');
      setTimeout(() => setFollowError(null), 4500);
    } finally {
      setIsTogglingFollow(false);
    }
  };

  // Filtragem e busca da aba de amigos e conexões
  const filteredFollowedProfiles = useMemo(() => {
    const q = memberSearchQuery.trim().toLowerCase().replace(/^@/, '');
    if (!q) return followedProfiles;
    return followedProfiles.filter((p) => {
      const nick = (p.publicUsername || '').toLowerCase().replace(/^@/, '');
      const uid = (p.userId || '').toLowerCase();
      const title = (p.honoraryTitle || '').toLowerCase();
      return nick.includes(q) || uid.includes(q) || title.includes(q);
    });
  }, [followedProfiles, memberSearchQuery]);

  const filteredFollowerProfiles = useMemo(() => {
    const q = memberSearchQuery.trim().toLowerCase().replace(/^@/, '');
    if (!q) return followerProfiles;
    return followerProfiles.filter((p) => {
      const nick = (p.publicUsername || '').toLowerCase().replace(/^@/, '');
      const uid = (p.userId || '').toLowerCase();
      const title = (p.honoraryTitle || '').toLowerCase();
      return nick.includes(q) || uid.includes(q) || title.includes(q);
    });
  }, [followerProfiles, memberSearchQuery]);

  const filteredDiscoverProfiles = useMemo(() => {
    const q = memberSearchQuery.trim().toLowerCase().replace(/^@/, '');
    if (!q) return popularMembers;
    return popularMembers.filter((p) => {
      const nick = (p.publicUsername || '').toLowerCase().replace(/^@/, '');
      const uid = (p.userId || '').toLowerCase();
      const title = (p.honoraryTitle || '').toLowerCase();
      return nick.includes(q) || uid.includes(q) || title.includes(q);
    });
  }, [popularMembers, memberSearchQuery]);

  // 1. Estatísticas Otaku Reais (Calculadas com precisão matemática absoluta)
  const stats = useMemo(() => {
    const list = currentDisplayedAnimes;
    const totalAnimes = list.length;
    let totalEps = 0;
    let totalMinutesRaw = 0;
    let ratedCount = 0;
    let scoreSum = 0;
    let completedCount = 0;
    let watchingCount = 0;

    list.forEach((a) => {
      const metrics = getAnimeWatchMetrics(a);
      totalEps += metrics.watchedEpisodes;
      totalMinutesRaw += metrics.watchedMinutes;
      if (typeof a.rating === 'number' && a.rating > 0) {
        scoreSum += a.rating;
        ratedCount++;
      }
      if (a.status === 'completed') completedCount++;
      if (a.status === 'watching' || a.status === 'waiting_new_episodes') watchingCount++;
    });

    const totalMinutes = Math.round(totalMinutesRaw);
    const days = Math.floor(totalMinutes / (24 * 60));
    const remainingHours = Math.floor((totalMinutes % (24 * 60)) / 60);
    const totalHours = Math.round(totalMinutes / 60);

    const formattedTime = days > 0 
      ? `${days}d ${remainingHours}h`
      : `${totalHours}h`;

    const meanScore = ratedCount > 0 ? (scoreSum / ratedCount).toFixed(1) : '—';
    const completedPercent = totalAnimes > 0 ? ((completedCount / totalAnimes) * 100).toFixed(0) : '0';
    const watchingPercent = totalAnimes > 0 ? ((watchingCount / totalAnimes) * 100).toFixed(0) : '0';

    return {
      totalAnimes,
      totalEps,
      days,
      remainingHours,
      totalHours,
      formattedTime,
      meanScore,
      completedCount,
      completedPercent,
      watchingCount,
      watchingPercent,
    };
  }, [currentDisplayedAnimes]);

  // 2. Animes do Top 5
  const top5Animes = useMemo(() => {
    const ids =
      (currentDisplayedProfile as any)?.top5AnimeIds ||
      currentDisplayedProfile?.favoriteAnimeIds ||
      [];
    const list: (Anime | null)[] = [null, null, null, null, null];

    ids.slice(0, 5).forEach((id: string, index: number) => {
      const found = currentDisplayedAnimes.find((a) => a.id === id);
      if (found) list[index] = found;
    });

    // Se nenhum estiver preenchido, sugere os melhores da coleção
    if (list.every((item) => item === null) && currentDisplayedAnimes.length > 0) {
      const sorted = [...currentDisplayedAnimes]
        .sort((a, b) => (b.rating || 0) - (a.rating || 0))
        .slice(0, 5);
      sorted.forEach((item, index) => {
        list[index] = item;
      });
    }

    return list;
  }, [currentDisplayedProfile, currentDisplayedAnimes]);

  // 3. Conquistas & Insígnias (Estritamente 5 slots, SEM preenchimento automático)
  const { allAchievements, slotBadges } = useMemo(() => {
    const ownerVerifiedEmail = effectiveIsOwner && auth.currentUser?.emailVerified === true
      ? auth.currentUser?.email
      : null;
    const isTargetAdmin = effectiveIsOwner
      ? isDeveloperEmail(auth.currentUser?.email) && auth.currentUser?.emailVerified === true
      : Boolean(currentDisplayedProfile?.isDeveloperAdmin);
    const result = calculateUserAchievements(currentDisplayedAnimes, ownerVerifiedEmail, isTargetAdmin);
    const calculated = result.achievements;
    const featured = currentDisplayedProfile?.featuredBadges || [];

    // Mapeia EXATAMENTE 5 slots (0 a 4). Sem auto-fill!
    const slots = [0, 1, 2, 3, 4].map((index) => {
      const badgeId = featured[index];
      if (!badgeId) return null;
      const ach = calculated.find((a) => a.id === badgeId && a.isUnlocked);
      return ach || null;
    });

    return {
      allAchievements: calculated,
      slotBadges: slots,
    };
  }, [currentDisplayedAnimes, currentDisplayedProfile, effectiveIsOwner]);

  useEffect(() => {
    setIsFriendStatsOpen(false);
  }, [currentDisplayedProfile?.userId]);

  // 4. Resenhas Filtradas
  const myReviews = useMemo(() => {
    const nick = (currentDisplayedProfile?.publicUsername || '').toLowerCase().replace(/^@/, '');
    const uid = currentDisplayedProfile?.userId;
    return reviews.filter(
      (r) =>
        (r.userNick && r.userNick.toLowerCase().replace(/^@/, '') === nick) ||
        (uid && r.userId === uid)
    );
  }, [reviews, currentDisplayedProfile]);

  // 5. Coleção Filtrada (Apenas busca pelo nome e filtro 'Todos')
  const filteredCollection = useMemo(() => {
    if (!collectionSearch.trim()) return currentDisplayedAnimes;
    const q = collectionSearch.toLowerCase();
    return currentDisplayedAnimes.filter((a) => a.title.toLowerCase().includes(q));
  }, [currentDisplayedAnimes, collectionSearch]);

  // Função para desequipar uma insígnia dos 5 slots do perfil
  const handleUnequipBadge = async (badgeId: string) => {
    if (!effectiveIsOwner || !onUpdateProfile) return;
    const current = (currentDisplayedProfile?.featuredBadges || []).filter((id) => id !== badgeId);
    await onUpdateProfile({
      ...profile,
      featuredBadges: current,
    });
  };

  // Helper para tag de status padronizada exatamente como na aba de lista
  const getAnimeStatusMeta = (status: AnimeStatus) => {
    const config = STATUS_CONFIG[status] || STATUS_CONFIG.plan_to_watch;
    return {
      label: config.shortLabel || config.label,
      badgeBg: config.badgeBg,
    };
  };

  // Compartilhar Perfil: atalho direto para compartilhar via menu nativo ou copiar link público
  const handleShareProfile = async () => {
    const nick =
      currentDisplayedProfile?.publicUsername ||
      currentDisplayedProfile?.userId ||
      currentUserId ||
      '';
    const shareUrl = `${window.location.origin}/?share=${encodeURIComponent(nick)}`;
    const displayName = currentDisplayedProfile?.displayName || nick || 'Otaku';
    const title = `Perfil de ${displayName} - WAnime`;
    const text = `Confira o perfil de ${displayName} no WAnime!`;

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title,
          text,
          url: shareUrl,
        });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }

    await copyToClipboard(shareUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const getBadgeTone = (tier: string): BadgeTone => {
    switch (tier) {
      case 'diamond':
        return 'cyan';
      case 'platinum':
        return 'purple';
      case 'gold':
        return 'gold';
      case 'silver':
        return 'blue';
      default:
        return 'amber';
    }
  };

  const visiblePopularMembers = useMemo(() => {
    const myNick = effectiveUsername;
    return popularMembers.filter((m) => {
      const mNick = (m.publicUsername || '').toLowerCase().replace(/^@/, '');
      if (effectiveUserId && m.userId === effectiveUserId) return false;
      if (myNick && mNick === myNick) return false;
      return true;
    });
  }, [popularMembers, effectiveUserId, effectiveUsername]);

  const renderMemberRow = (
    member: UserProfile,
    options?: { isFollowingMeBadge?: boolean; showMutualBadge?: boolean; followBackStyle?: boolean }
  ) => {
    const cleanNick = (member.publicUsername || '').toLowerCase().replace(/^@/, '');
    const isFollowedByMe =
      followingList.includes(cleanNick) ||
      Boolean(member.userId && followingList.includes(member.userId.toLowerCase()));
    const isFollowerToo = followerProfiles.some(
      (f) =>
        (f.userId && f.userId === member.userId) ||
        (f.publicUsername && f.publicUsername.toLowerCase().replace(/^@/, '') === cleanNick)
    );
    const isMe =
      Boolean(effectiveUserId && member.userId === effectiveUserId) ||
      Boolean(effectiveUsername && cleanNick === effectiveUsername);

    const statusTags: string[] = [];
    if (member.isDeveloperAdmin) statusTags.push('DEV');
    if (options?.showMutualBadge && isFollowerToo) {
      statusTags.push('Mútuo');
    } else if (options?.isFollowingMeBadge && !isFollowedByMe) {
      statusTags.push('Segue você');
    }

    return (
      <div
        key={member.userId || member.publicUsername}
        className="py-3 flex items-center justify-between gap-3"
      >
        <button
          type="button"
          onClick={() => handleVisitUser(member.userId || member.publicUsername, 'friends')}
          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer group"
        >
          <div className="w-11 h-11 rounded-full overflow-hidden bg-neutral-900 ring-1 ring-white/15 group-hover:ring-amber-400/60 shrink-0 transition-all">
            {member.customAvatarUrl ? (
              <img
                src={member.customAvatarUrl}
                alt={member.publicUsername}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-xs font-black text-amber-400 bg-amber-400/10">
                {(member.publicUsername || 'O').slice(0, 2).toUpperCase()}
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-sm font-bold text-white group-hover:text-amber-300 truncate transition-colors">
                {member.publicUsername || `@${cleanNick}`}
              </span>
              {statusTags.map((tag) => (
                <React.Fragment key={tag}>
                  <span className="text-neutral-600 text-[10px]" aria-hidden="true">·</span>
                  <span
                    className={`text-[10px] font-semibold shrink-0 whitespace-nowrap ${
                      tag === 'DEV'
                        ? 'text-purple-300'
                        : tag === 'Segue você'
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                    }`}
                  >
                    {tag}
                  </span>
                </React.Fragment>
              ))}
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-neutral-500 min-w-0">
              <span className="truncate">@{cleanNick}</span>
              {member.honoraryTitle && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate text-neutral-400">{member.honoraryTitle}</span>
                </>
              )}
            </div>
          </div>
        </button>

        {!isMe && (
          <button
            type="button"
            onClick={() => handleToggleFollowUser(member.userId || member.publicUsername)}
            className={`h-8 px-3.5 rounded-xl text-xs font-semibold shrink-0 transition-colors cursor-pointer active:scale-95 whitespace-nowrap ${
              isFollowedByMe
                ? 'bg-white/[0.08] hover:bg-rose-500/20 text-neutral-200 hover:text-rose-200'
                : options?.followBackStyle
                  ? 'bg-emerald-400 hover:bg-emerald-300 text-neutral-950 font-bold'
                  : 'bg-amber-400 hover:bg-amber-300 text-neutral-950 font-bold'
            }`}
          >
            {isFollowedByMe
              ? 'Seguindo'
              : options?.followBackStyle
                ? 'Seguir de volta'
                : 'Seguir'}
          </button>
        )}
      </div>
    );
  };

  const displayedNickLabel = `@${(currentDisplayedProfile?.publicUsername || 'Otaku').replace(/^@/, '')}`;

  if (isFriendStatsOpen && !effectiveIsOwner && currentDisplayedProfile) {
    return (
      <div className="w-full max-w-4xl mx-auto px-3 sm:px-4 pt-3 pb-24 animate-in fade-in duration-150">
        <StatsView
          animes={currentDisplayedAnimes}
          ownerLabel={displayedNickLabel}
          backLabel={`Voltar para ${displayedNickLabel}`}
          onBackToProfile={() => {
            setIsFriendStatsOpen(false);
            scrollToTop();
          }}
        />
      </div>
    );
  }

  return (
    <div className="w-full max-w-4xl mx-auto pb-24 animate-in fade-in duration-200 -mx-1 sm:mx-auto">
      {/* Aviso de erro de busca de perfil */}
      {visitedError && (
        <div className="mx-3 mt-3 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center gap-2">
          <Info className="w-4 h-4 shrink-0" />
          <span>{visitedError}</span>
        </div>
      )}

      {/* Toast de Link Copiado */}
      {copiedLink && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-emerald-500 text-slate-950 font-black text-xs shadow-2xl animate-in fade-in">
          Link do perfil copiado!
        </div>
      )}

      {/* Aviso de erro ao seguir/deixar de seguir */}
      {followError && (
        <div
          role="alert"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] px-4 py-2.5 rounded-xl bg-rose-950/95 border border-rose-500/40 text-rose-200 font-semibold text-xs shadow-2xl backdrop-blur-md text-center animate-in fade-in"
        >
          {followError}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 1. CABEÇALHO ABERTO NO PRETO PURO (INSPIRAÇÃO INSTAGRAM — SEM CAIXAS)     */}
      {/* ========================================================================= */}
      <div className="w-full bg-black">
        {/* Banner limpo fundindo suavemente no preto puro */}
        <div className="relative w-full aspect-[16/7] sm:aspect-[21/8] max-h-56 sm:max-h-64 overflow-hidden bg-neutral-950">
          {currentDisplayedProfile?.customBannerUrl ? (
            <img
              src={currentDisplayedProfile.customBannerUrl}
              alt="Banner do Perfil"
              referrerPolicy="no-referrer"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
              className="w-full h-full object-cover object-center"
            />
          ) : (
            <div
              onClick={effectiveIsOwner ? handleOpenEdit : undefined}
              className={`relative w-full h-full bg-gradient-to-br from-neutral-900 via-[#121216] to-black ${
                effectiveIsOwner ? 'cursor-pointer group' : ''
              }`}
            >
              {effectiveIsOwner && (
                <>
                  <div
                    className="absolute inset-0 opacity-[0.06] pointer-events-none"
                    style={{
                      backgroundImage:
                        'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.85) 1px, transparent 0)',
                      backgroundSize: '18px 18px',
                    }}
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenEdit();
                    }}
                    className="absolute top-3 right-3 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/55 hover:bg-black/80 text-neutral-300 hover:text-white text-[11px] font-medium border border-white/10 transition-colors cursor-pointer backdrop-blur-sm"
                    aria-label="Adicionar capa"
                  >
                    <ImageIcon className="w-3 h-3 text-amber-400/90" />
                    <span>Capa</span>
                  </button>
                </>
              )}
            </div>
          )}

          {/* Seta branca limpa flutuando sobre o banner (sem barra preta extra e sem @nick repetido) */}
          {isVisiting && (
            <button
              type="button"
              onClick={handleReturnToMyProfile}
              aria-label="Voltar"
              title="Voltar"
              className="absolute top-3 left-3 z-20 w-10 h-10 flex items-center justify-center rounded-full bg-black/25 hover:bg-black/45 text-white transition-colors cursor-pointer active:scale-95 ring-1 ring-black/40"
            >
              <ArrowLeft
                className="w-5 h-5"
                strokeWidth={2.5}
                style={{ filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.9)) drop-shadow(0 0 1px rgba(0,0,0,0.95))' }}
              />
            </button>
          )}

          <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black via-black/60 to-transparent pointer-events-none" />
        </div>

        {/* Bloco principal aberto: Avatar + 3 contadores clicáveis + Identidade + Ações */}
        <div className="px-4 sm:px-6 pb-4">
          {/* Linha Avatar + 3 Contadores estilo Instagram */}
          <div className="flex items-end gap-4 sm:gap-8 -mt-10 sm:-mt-12 relative z-10">
            <button
              type="button"
              onClick={effectiveIsOwner ? handleOpenEdit : undefined}
              disabled={!effectiveIsOwner}
              title={effectiveIsOwner ? 'Editar perfil' : undefined}
              className={`relative shrink-0 ${
                effectiveIsOwner ? 'cursor-pointer active:scale-95 transition-transform' : 'cursor-default'
              }`}
            >
              <AvatarFrameOverlay frameId={currentDisplayedProfile?.equippedFrameId}>
                <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden bg-black ring-2 ring-black">
                  {currentDisplayedProfile?.customAvatarUrl ? (
                    <img
                      src={currentDisplayedProfile.customAvatarUrl}
                      alt={currentDisplayedProfile.publicUsername || 'Avatar'}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-300 font-black text-2xl">
                      {(currentDisplayedProfile?.publicUsername || 'O').slice(0, 2).toUpperCase()}
                    </div>
                  )}
                </div>
              </AvatarFrameOverlay>
              {effectiveIsOwner && !currentDisplayedProfile?.customAvatarUrl && (
                <span
                  aria-hidden="true"
                  className="absolute -bottom-0.5 -right-0.5 z-20 w-6 h-6 rounded-full bg-amber-400 text-black flex items-center justify-center ring-2 ring-black shadow-md"
                >
                  <Camera className="w-3.5 h-3.5" strokeWidth={2.5} />
                </span>
              )}
            </button>

            <div className="flex-1 grid grid-cols-3 gap-2 pb-1.5 text-center sm:text-left">
              <button
                type="button"
                onClick={() => setProfileSectionTab('collection')}
                className="flex flex-col sm:items-start items-center cursor-pointer hover:opacity-80 transition-opacity"
              >
                <span className="text-base sm:text-lg font-black text-white tabular-nums leading-tight">
                  {stats.totalAnimes}
                </span>
                <span className="text-[11px] sm:text-xs text-neutral-400">animes</span>
              </button>

              <button
                type="button"
                onClick={() => setProfileSectionTab('reviews')}
                className="flex flex-col sm:items-start items-center cursor-pointer hover:opacity-80 transition-opacity"
              >
                <span className="text-base sm:text-lg font-black text-white tabular-nums leading-tight">
                  {profileUserReviews.length}
                </span>
                <span className="text-[11px] sm:text-xs text-neutral-400">resenhas</span>
              </button>

              {effectiveIsOwner ? (
                <button
                  type="button"
                  onClick={() => setProfileSectionTab('friends')}
                  className="flex flex-col sm:items-start items-center cursor-pointer hover:opacity-80 transition-opacity"
                >
                  <span className="text-base sm:text-lg font-black text-white tabular-nums leading-tight">
                    {followingList.length}
                  </span>
                  <span className="text-[11px] sm:text-xs text-neutral-400">seguindo</span>
                </button>
              ) : (
                <div className="flex flex-col sm:items-start items-center">
                  <span className="text-base sm:text-lg font-black text-white tabular-nums leading-tight">
                    {stats.meanScore}
                  </span>
                  <span className="text-[11px] sm:text-xs text-neutral-400">nota média</span>
                </div>
              )}
            </div>
          </div>

          {/* @Nick, selo DEV discreto, título honorário e bio */}
          <div className="mt-3 space-y-0.5">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-base sm:text-lg font-black text-white tracking-tight truncate leading-tight">
                @{currentDisplayedProfile?.publicUsername?.replace(/^@/, '') || 'Otaku'}
              </h1>
              {isDevAdmin && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-purple-300 shrink-0 whitespace-nowrap">
                  <ShieldCheck className="w-3.5 h-3.5 text-purple-400" />
                  <span>DEV</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-amber-400 text-xs font-semibold min-w-0">
              <Crown className="w-3 h-3 fill-amber-400 shrink-0" />
              <span className="truncate">{currentDisplayedProfile?.honoraryTitle || 'Viajante dos Animes'}</span>
            </div>

            <div
              ref={bioBoxRef}
              className="pt-1 max-h-[54px] overflow-hidden flex items-start"
            >
              <p className={`w-full text-neutral-300 break-words ${BIO_SIZE_TIERS[bioSizeTier]}`}>
                {displayedBio}
              </p>
            </div>
          </div>

          {/* Faixa única de ações compactas (sem disputar espaço) */}
          <div className="mt-3.5 flex items-center gap-2">
            {effectiveIsOwner ? (
              <>
                <button
                  type="button"
                  onClick={handleOpenEdit}
                  className="flex-1 h-9 sm:h-10 px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer active:scale-[0.98] whitespace-nowrap"
                >
                  Editar perfil
                </button>
                <button
                  type="button"
                  id="btn-share-profile-banner"
                  onClick={() => {
                    if (onOpenSocialCard) {
                      setIsShareMenuOpen(true);
                    } else {
                      handleShareProfile();
                    }
                  }}
                  className="flex-1 h-9 sm:h-10 px-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white text-[11px] sm:text-xs tracking-tight font-semibold transition-colors cursor-pointer active:scale-[0.98] whitespace-nowrap"
                >
                  Compartilhar/Card
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={isTogglingFollow}
                  onClick={handleToggleFollow}
                  className={`flex-1 h-9 sm:h-10 px-3 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer active:scale-[0.98] disabled:opacity-60 whitespace-nowrap ${
                    isFollowingCurrent
                      ? 'bg-white/[0.08] hover:bg-rose-500/20 text-white hover:text-rose-200'
                      : 'bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold'
                  }`}
                >
                  {isFollowingCurrent ? <UserCheck className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                  <span>{isFollowingCurrent ? 'Seguindo' : 'Seguir'}</span>
                </button>
                <button
                  type="button"
                  id="btn-compare-lists-action"
                  onClick={() => setIsVersusModalOpen(true)}
                  className="flex-1 h-9 sm:h-10 px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer active:scale-[0.98] whitespace-nowrap"
                >
                  <Swords className="w-4 h-4 text-amber-400" />
                  <span>Comparar Listas</span>
                </button>
                <button
                  type="button"
                  id="btn-share-profile-banner"
                  onClick={handleShareProfile}
                  title="Compartilhar perfil"
                  aria-label="Compartilhar perfil"
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer active:scale-95"
                >
                  <Share2 className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Faixa compacta de estatísticas direto no preto (linhas finas, sem caixa) */}
        <div
          id="container-profile-stats"
          className="px-4 sm:px-6 py-2.5 border-y border-white/10 flex items-center justify-between gap-3 flex-wrap"
        >
          <div className="flex items-center gap-3 sm:gap-5 text-xs text-neutral-400 flex-wrap">
            <span className="inline-flex items-center gap-1" title={`Total aproximado: ${stats.totalHours.toLocaleString('pt-BR')} horas assistidas`}>
              <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <strong className="text-white font-bold tabular-nums">{stats.formattedTime}</strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <Film className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <strong className="text-white font-bold tabular-nums">{stats.totalEps.toLocaleString('pt-BR')}</strong>
              <span className="hidden sm:inline">eps</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0" />
              <strong className="text-white font-bold tabular-nums">{stats.meanScore}</strong>
            </span>
          </div>

          {(effectiveIsOwner ? Boolean(onOpenStatsDetail) : true) && (
            <button
              type="button"
              id="btn-open-full-stats"
              onClick={() => {
                if (effectiveIsOwner) {
                  onOpenStatsDetail?.();
                } else {
                  setIsFriendStatsOpen(true);
                  scrollToTop();
                }
              }}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-neutral-400 hover:text-amber-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Estatísticas</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Fileira horizontal de Insígnias (estilo destaques circulares, sem caixa gigante) */}
        <div className="px-4 sm:px-6 py-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-neutral-300">Insígnias</span>
            <button
              type="button"
              id="btn-view-all-badges"
              onClick={() => setIsBadgesModalOpen(true)}
              className="text-[11px] font-semibold text-neutral-400 hover:text-amber-300 inline-flex items-center gap-0.5 transition-colors cursor-pointer"
            >
              <span>Ver todas</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-5 gap-2 sm:gap-4 items-center">
            {slotBadges.map((badge, slotIndex) => {
              if (badge) {
                return (
                  <button
                    key={`slot-badge-${slotIndex}-${badge.id}`}
                    type="button"
                    onClick={() => setIsBadgesModalOpen(true)}
                    title={effectiveIsOwner ? `${badge.title} - Gerenciar insígnias` : badge.title}
                    className="flex flex-col items-center justify-center cursor-pointer transition-transform hover:scale-105 active:scale-95"
                  >
                    <HexBadge
                      badgeId={badge.id}
                      title={badge.title}
                      icon={badge.icon}
                      tone={getBadgeTone(badge.tier)}
                      isUnlocked={true}
                      size="sm"
                      showSubtitle={false}
                      onClick={() => setIsBadgesModalOpen(true)}
                    />
                  </button>
                );
              }

              return (
                <button
                  key={`slot-empty-${slotIndex}`}
                  type="button"
                  onClick={() => {
                    if (effectiveIsOwner) setIsBadgesModalOpen(true);
                  }}
                  disabled={!effectiveIsOwner}
                  title={effectiveIsOwner ? 'Adicionar insígnia' : 'Vazio'}
                  className={`flex flex-col items-center gap-1 py-1 transition-opacity ${
                    effectiveIsOwner ? 'cursor-pointer hover:opacity-100 opacity-75' : 'cursor-default opacity-25'
                  }`}
                >
                  <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full border border-dashed border-white/25 flex items-center justify-center text-neutral-400">
                    {effectiveIsOwner && <Plus className="w-4 h-4" />}
                  </div>
                  <span className="text-[10px] text-neutral-500">
                    {effectiveIsOwner ? 'Slot' : '—'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Barra de ícones rente — 1º Top 5 & Coleção | 2º Feed | 3º Minhas Resenhas | 4º Amigos */}
        <div
          className={`grid border-y border-white/10 bg-black ${
            effectiveIsOwner ? 'grid-cols-4' : 'grid-cols-2'
          }`}
        >
          <button
            type="button"
            onClick={() => setProfileSectionTab('collection')}
            aria-label="Top 5 e Coleção"
            title="Top 5 e Coleção"
            className={`min-h-[46px] flex items-center justify-center border-b-2 transition-colors cursor-pointer ${
              profileSectionTab === 'collection'
                ? 'border-amber-400 text-white'
                : 'border-transparent text-neutral-500 hover:text-neutral-300'
            }`}
          >
            <Tv className="w-5 h-5" />
          </button>

          {effectiveIsOwner && (
            <button
              type="button"
              onClick={() => setProfileSectionTab('feed')}
              aria-label="Feed de Resenhas"
              title="Resenhas"
              className={`min-h-[46px] flex items-center justify-center border-b-2 transition-colors cursor-pointer ${
                profileSectionTab === 'feed'
                  ? 'border-amber-400 text-white'
                  : 'border-transparent text-neutral-500 hover:text-neutral-300'
              }`}
            >
              <MessageSquare className="w-5 h-5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setProfileSectionTab('reviews')}
            aria-label={effectiveIsOwner ? 'Minhas Resenhas' : 'Resenhas'}
            title={effectiveIsOwner ? 'Minhas Resenhas' : 'Resenhas'}
            className={`min-h-[46px] flex items-center justify-center border-b-2 transition-colors cursor-pointer ${
              profileSectionTab === 'reviews'
                ? 'border-amber-400 text-white'
                : 'border-transparent text-neutral-500 hover:text-neutral-300'
            }`}
          >
            <Grid3x3 className="w-5 h-5" />
          </button>

          {effectiveIsOwner && (
            <button
              type="button"
              onClick={() => setProfileSectionTab('friends')}
              aria-label="Amigos e Conexões"
              title="Amigos"
              className={`min-h-[46px] flex items-center justify-center border-b-2 transition-colors cursor-pointer ${
                profileSectionTab === 'friends'
                  ? 'border-amber-400 text-white'
                  : 'border-transparent text-neutral-500 hover:text-neutral-300'
              }`}
            >
              <Users className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* CONTEÚDO DAS ABAS                                                         */}
      {/* ========================================================================= */}

      {/* ABA A: RESENHAS EM GRADE 3×3 (PRÓPRIAS OU DO AMIGO VISITADO — SEM LIMITE) */}
      {profileSectionTab === 'reviews' && (
        <div className="animate-in fade-in duration-200">
          {isLoadingProfileReviews ? (
            <div className="grid grid-cols-3 gap-0.5 sm:gap-1 pt-0.5">
              {[0, 1, 2, 3, 4, 5].map((idx) => (
                <div key={idx} className="aspect-[3/4] bg-neutral-900 animate-pulse" />
              ))}
            </div>
          ) : profileUserReviews.length === 0 ? (
            <div className="px-6 py-14 text-center space-y-3">
              <div className="w-12 h-12 rounded-full border border-white/15 flex items-center justify-center text-neutral-500 mx-auto">
                <Feather className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold text-white">
                  {effectiveIsOwner
                    ? 'Nenhuma resenha publicada ainda'
                    : 'Este perfil ainda não publicou resenhas'}
                </p>
                {effectiveIsOwner && (
                  <p className="text-xs text-neutral-500 max-w-xs mx-auto">
                    Suas análises ficam salvas no seu perfil e aparecem nesta grade.
                  </p>
                )}
              </div>
              {effectiveIsOwner && (
                <button
                  type="button"
                  onClick={() => setIsWriteReviewOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs transition-colors cursor-pointer active:scale-95"
                >
                  <Plus className="w-4 h-4" />
                  <span>Escrever primeira resenha</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-0.5 sm:gap-1 pt-0.5">
              {profileUserReviews.map((rev) => (
                <button
                  key={rev.id}
                  type="button"
                  onClick={() => openFullReview(rev)}
                  title={`${rev.animeTitle} — ${Number(rev.rating).toFixed(1)}`}
                  className="group relative aspect-[3/4] w-full overflow-hidden bg-neutral-900 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  {rev.animeCoverUrl ? (
                    <img
                      src={rev.animeCoverUrl}
                      alt={rev.animeTitle}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-2 bg-gradient-to-br from-neutral-800 to-neutral-950 text-neutral-500">
                      <Film className="w-6 h-6 mb-1" />
                    </div>
                  )}

                  <div className="absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-black/70 to-transparent pointer-events-none" />
                  <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/90 via-black/45 to-transparent pointer-events-none" />

                  {rev.hasSpoilers && (
                    <span
                      title="Contém spoilers"
                      className="absolute top-1.5 left-1.5 p-1 rounded-md bg-black/70 text-amber-400"
                    >
                      <AlertTriangle className="w-3 h-3" />
                    </span>
                  )}

                  <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-black/70 text-amber-300 text-[10px] font-black tabular-nums">
                    <Star className="w-2.5 h-2.5 fill-amber-300" />
                    {Number(rev.rating).toFixed(1)}
                  </span>

                  <p className="absolute inset-x-1.5 bottom-1.5 text-[10px] sm:text-[11px] font-bold text-white leading-tight line-clamp-2 drop-shadow">
                    {rev.animeTitle}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ABA B: TOP 5 PÓDIO & COLEÇÃO COMPLETA */}
      {profileSectionTab === 'collection' && (
        <div className="px-3 sm:px-6 pt-4 space-y-6 animate-in fade-in duration-200">
          <Top5Podium
            animes={top5Animes}
            isEditable={effectiveIsOwner}
            onEdit={() => setIsEditTop5Open(true)}
            onSelectAnime={handleOpenAnimeInfo}
          />

          <div className="pt-4 border-t border-white/10 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <h3 className="text-sm font-bold text-white">
                Coleção <span className="text-neutral-500 font-normal">· {currentDisplayedAnimes.length}</span>
              </h3>

              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Filtrar anime por nome..."
                  value={collectionSearch}
                  onChange={(e) => setCollectionSearch(e.target.value)}
                  className="w-full pl-9 pr-8 py-2 rounded-xl bg-white/[0.06] text-white text-xs placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-amber-400 transition-colors"
                />
                {collectionSearch && (
                  <button
                    type="button"
                    onClick={() => setCollectionSearch('')}
                    aria-label="Limpar busca"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {filteredCollection.length === 0 ? (
              <p className="py-10 text-center text-neutral-500 text-xs">
                Nenhum anime encontrado com este nome.
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
                {filteredCollection.map((anime) => {
                  const statusMeta = getAnimeStatusMeta(anime.status);

                  return (
                    <div
                      key={anime.id}
                      onClick={() => handleOpenAnimeInfo(anime)}
                      title={`${anime.title} - Ver detalhes`}
                      className="group relative rounded-xl overflow-hidden bg-neutral-950 hover:opacity-95 transition-all cursor-pointer flex flex-col"
                    >
                      <div className="relative aspect-[3/4.2] w-full overflow-hidden bg-neutral-900 shrink-0">
                        {anime.coverUrl ? (
                          <img
                            src={anime.coverUrl}
                            alt={anime.title}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-neutral-600 text-xs">
                            Sem Capa
                          </div>
                        )}

                        <div className="absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-black/75 to-transparent pointer-events-none" />
                        <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black via-black/60 to-transparent pointer-events-none" />

                        {typeof anime.rating === 'number' && anime.rating > 0 && (
                          <div className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-black/80 text-amber-300 text-[10px] font-black flex items-center gap-0.5 tabular-nums">
                            <Star className="w-2.5 h-2.5 fill-amber-300 text-amber-300" />
                            <span>{Number(anime.rating).toFixed(1)}</span>
                          </div>
                        )}

                        <div className={`absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-md text-[9.5px] font-bold ${statusMeta.badgeBg}`}>
                          {statusMeta.label}
                        </div>
                      </div>

                      <div className="pt-1.5 pb-1 flex-1 flex flex-col justify-between">
                        <span className="text-xs font-semibold text-white line-clamp-1 group-hover:text-amber-300 transition-colors">
                          {anime.title}
                        </span>

                        {!effectiveIsOwner && onAddAnimeFromFriend && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onAddAnimeFromFriend({
                                title: anime.title,
                                coverUrl: anime.coverUrl,
                                totalEpisodes: anime.totalEpisodes,
                                rating: anime.rating,
                              });
                            }}
                            className="mt-1.5 w-full py-1 rounded-lg bg-white/[0.08] hover:bg-amber-400 text-amber-300 hover:text-slate-950 text-[10px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Salvar na Lista</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ABA C: FEED LIMPO (GERAL | AMIGOS COM CARROSSEL DE AVATARES) */}
      {profileSectionTab === 'feed' && (
        <div className="animate-in fade-in duration-200">
          {/* Sub-barra limpa em linha única com sublinhado (sem blocos empilhados) */}
          <div className="px-4 sm:px-6 flex items-center justify-between border-b border-white/10">
            <div className="flex items-center gap-5">
              <button
                type="button"
                onClick={() => setFeedSubFilter('general')}
                className={`py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  feedSubFilter === 'general'
                    ? 'border-white text-white'
                    : 'border-transparent text-neutral-500 hover:text-neutral-300'
                }`}
              >
                Geral
              </button>
              <button
                type="button"
                onClick={() => setFeedSubFilter('friends')}
                className={`py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  feedSubFilter === 'friends'
                    ? 'border-white text-white'
                    : 'border-transparent text-neutral-500 hover:text-neutral-300'
                }`}
              >
                Amigos
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {isOwner && (
                <button
                  type="button"
                  id="btn-write-review-feed"
                  onClick={() => setIsWriteReviewOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 text-amber-300 text-xs font-bold transition-colors cursor-pointer active:scale-95 whitespace-nowrap"
                >
                  <span>Escrever</span>
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                </button>
              )}
              <button
                type="button"
                title="Atualizar feed"
                aria-label="Atualizar feed"
                onClick={handleRefreshFeed}
                disabled={isRefreshingFeed || isLoadingFriendsFeed}
                className="p-2 rounded-lg text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-40"
              >
                <RefreshCw className={`w-4 h-4 ${isRefreshingFeed || isLoadingFriendsFeed ? 'animate-spin text-amber-400' : ''}`} />
              </button>
            </div>
          </div>

          {/* Carrossel horizontal de avatares dos amigos (quando Amigos estiver ativo) */}
          {feedSubFilter === 'friends' && (
            <div className="px-4 sm:px-6 py-3 border-b border-white/10">
              {isLoadingFollowed ? (
                <div className="flex items-center gap-3 overflow-x-auto no-scrollbar">
                  {[0, 1, 2, 3].map((idx) => (
                    <div key={idx} className="w-12 h-12 rounded-full bg-neutral-900 animate-pulse shrink-0" />
                  ))}
                </div>
              ) : followedProfiles.length === 0 ? (
                <div className="flex items-center justify-between gap-3 py-1">
                  <p className="text-xs text-neutral-400">
                    Você ainda não segue nenhum amigo.
                  </p>
                  <button
                    type="button"
                    onClick={() => setProfileSectionTab('friends')}
                    className="text-xs font-bold text-amber-400 hover:text-amber-300 cursor-pointer whitespace-nowrap"
                  >
                    Buscar amigos →
                  </button>
                </div>
              ) : (
                <div className="flex items-start gap-3.5 overflow-x-auto no-scrollbar pb-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedFriendUid(null)}
                    className="flex flex-col items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <div
                      className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                        selectedFriendUid === null
                          ? 'ring-2 ring-amber-400 bg-amber-400/15 text-amber-300'
                          : 'bg-white/[0.06] text-neutral-400 hover:bg-white/[0.12]'
                      }`}
                    >
                      <Users className="w-5 h-5" />
                    </div>
                    <span className={`text-[10px] max-w-[56px] truncate ${selectedFriendUid === null ? 'text-white font-bold' : 'text-neutral-500'}`}>
                      Todos
                    </span>
                  </button>

                  {followedProfiles.map((friend) => {
                    const isActive = selectedFriendUid === friend.userId;
                    const shortNick = (friend.publicUsername || 'amigo').replace(/^@/, '');
                    return (
                      <button
                        key={friend.userId || shortNick}
                        type="button"
                        onClick={() => setSelectedFriendUid(isActive ? null : friend.userId)}
                        className="flex flex-col items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <div
                          className={`w-12 h-12 rounded-full overflow-hidden bg-neutral-900 transition-all ${
                            isActive
                              ? 'ring-2 ring-amber-400 ring-offset-2 ring-offset-black'
                              : 'ring-1 ring-white/15 opacity-80 hover:opacity-100'
                          }`}
                        >
                          {friend.customAvatarUrl ? (
                            <img
                              src={friend.customAvatarUrl}
                              alt={shortNick}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-xs font-black text-amber-400 bg-amber-400/10">
                              {shortNick.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                        </div>
                        <span className={`text-[10px] max-w-[60px] truncate ${isActive ? 'text-white font-bold' : 'text-neutral-500'}`}>
                          {shortNick}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {feedError && (
            <div className="mx-4 mt-3 p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{feedError}</span>
              </div>
              <button
                type="button"
                onClick={() => setFeedError(null)}
                className="text-rose-300 hover:text-white p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Lista aberta de resenhas separadas apenas por linha fina */}
          {feedSubFilter === 'friends' && isLoadingFriendsFeed ? (
            <div className="px-4 py-12 text-center text-xs text-neutral-500">
              Carregando resenhas dos seus amigos...
            </div>
          ) : displayedFeedReviews.length === 0 ? (
            <div className="px-6 py-14 text-center space-y-2">
              <MessageSquare className="w-7 h-7 text-neutral-600 mx-auto" />
              <h4 className="text-sm font-bold text-neutral-200">
                {feedSubFilter === 'friends'
                  ? selectedFriendUid
                    ? 'Este amigo ainda não publicou resenhas'
                    : 'Nenhuma resenha dos seus amigos ainda'
                  : 'Nenhuma resenha disponível no momento'}
              </h4>
              <p className="text-xs text-neutral-500 max-w-xs mx-auto">
                {feedSubFilter === 'friends'
                  ? 'Todas as resenhas salvas pelos amigos que você segue aparecem aqui.'
                  : 'Toque no botão de atualizar ou escreva sua própria análise.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/10">
              {displayedFeedReviews.map((rev) => {
                const isMine = checkIsMyReview(rev);
                const hasSpoiler = rev.hasSpoilers;
                const isSpoilerRevealed = Boolean(revealedSpoilers[rev.id]);
                const isExternal = rev.source === 'anilist' || rev.source === 'mal';
                const currentUid = auth.currentUser?.uid;
                const isLiked = !isExternal && (
                  likedReviews[rev.id] !== undefined
                    ? likedReviews[rev.id]
                    : Boolean(currentUid && rev.likedBy?.includes(currentUid))
                );
                const currentLikes = reviewLikesCount[rev.id] ?? (rev.likesCount || 0);
                const displayContent = (isExternal && translatedContents[rev.id]) ? translatedContents[rev.id] : rev.content;
                const isTranslating = Boolean(isExternal && translatingIds[rev.id]);
                const hasMoreContent = displayContent.length > 140;
                const sourceLabel = rev.source === 'mal' ? 'MAL' : rev.source === 'anilist' ? 'AniList' : 'WAnime';

                const matchedAnime = animes.find(
                  (a) =>
                    String(a.id) === String(rev.animeId) ||
                    a.title.toLowerCase() === rev.animeTitle.toLowerCase()
                );

                return (
                  <article
                    key={rev.id}
                    data-review-id={rev.id}
                    ref={(el) => {
                      reviewCardRefs.current[rev.id] = el;
                    }}
                    className="px-4 sm:px-6 py-4 space-y-2.5"
                  >
                    {/* Autor + metadados quietos sem pills + nota */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (rev.source === 'wanime' && (rev.userId || rev.userNick)) {
                              handleVisitUser(rev.userId || rev.userNick || '', 'feed');
                            }
                          }}
                          className={`w-8 h-8 rounded-full overflow-hidden bg-neutral-900 shrink-0 ${
                            rev.source === 'wanime' ? 'cursor-pointer' : 'cursor-default'
                          }`}
                        >
                          {rev.userAvatarUrl ? (
                            <img
                              src={rev.userAvatarUrl}
                              alt={rev.userDisplayName}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[10px] font-black text-amber-400 bg-amber-400/10">
                              {rev.userDisplayName.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                        </button>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs">
                            <span
                              onClick={() => {
                                if (rev.source === 'wanime' && (rev.userId || rev.userNick)) {
                                  handleVisitUser(rev.userId || rev.userNick || '', 'feed');
                                }
                              }}
                              className={`font-bold text-white truncate max-w-[140px] sm:max-w-[200px] ${
                                rev.source === 'wanime' ? 'cursor-pointer hover:text-amber-300' : ''
                              }`}
                            >
                              {rev.userDisplayName}
                            </span>
                            <span className="text-neutral-600" aria-hidden="true">·</span>
                            <span className={rev.source === 'wanime' ? 'text-amber-400/90 font-medium' : 'text-neutral-500'}>
                              {sourceLabel}
                            </span>
                            <span className="text-neutral-600" aria-hidden="true">·</span>
                            <span className="text-neutral-500 shrink-0">{formatTimeAgo(rev.createdAt)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="inline-flex items-center gap-1 text-amber-400 text-xs font-black tabular-nums">
                          <Star className="w-3 h-3 fill-amber-400" />
                          {Number(rev.rating).toFixed(1)}
                        </span>

                        {isMine && (
                          <button
                            type="button"
                            title="Excluir minha resenha"
                            onClick={() => setReviewToDelete(rev)}
                            className="p-1 text-neutral-500 hover:text-red-400 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Capa + título + texto diretamente no fundo preto */}
                    <div
                      onClick={() => openFullReview(rev)}
                      className="flex items-start gap-3 cursor-pointer group"
                    >
                      <div
                        onClick={(e) => {
                          if (matchedAnime && onOpenAnimeDetail) {
                            e.stopPropagation();
                            onOpenAnimeDetail(matchedAnime);
                          }
                        }}
                        className="w-14 h-20 rounded-lg overflow-hidden bg-neutral-900 shrink-0"
                      >
                        {rev.animeCoverUrl ? (
                          <img
                            src={rev.animeCoverUrl}
                            alt={rev.animeTitle}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              (e.target as HTMLElement).style.display = 'none';
                            }}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-neutral-600">
                            <Film className="w-4 h-4" />
                          </div>
                        )}
                      </div>

                      <div className="flex-1 min-w-0 space-y-1">
                        <h4 className="text-sm font-bold text-white group-hover:text-amber-300 transition-colors truncate">
                          {rev.animeTitle}
                        </h4>

                        {hasSpoiler && !isSpoilerRevealed ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSpoiler(rev.id);
                            }}
                            className="inline-flex items-center gap-1.5 text-xs text-amber-300 font-medium hover:text-amber-200 cursor-pointer"
                          >
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>Contém spoilers · Revelar</span>
                          </button>
                        ) : (
                          <div className="space-y-1">
                            {isTranslating && (
                              <span className="block text-[10px] font-semibold text-sky-400">
                                Traduzindo...
                              </span>
                            )}
                            <p className="text-xs sm:text-[13px] text-neutral-300 leading-relaxed line-clamp-3">
                              {displayContent}
                            </p>
                            {hasMoreContent && (
                              <span className="inline-block text-[11px] font-semibold text-amber-400 group-hover:text-amber-300">
                                Ler completa →
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Curtir */}
                    <div className="flex items-center pl-[68px]">
                      {isExternal ? (
                        <span
                          title={`Curtidas oficiais do ${rev.source === 'mal' ? 'MyAnimeList' : 'AniList'} (somente visualização)`}
                          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-neutral-500 tabular-nums"
                        >
                          <Heart className="w-3.5 h-3.5" />
                          <span>{currentLikes}</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={likingReviewIds.has(rev.id)}
                          onClick={() => handleToggleLike(rev)}
                          className={`inline-flex items-center gap-1.5 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 tabular-nums ${
                            isLiked ? 'text-rose-400' : 'text-neutral-500 hover:text-white'
                          }`}
                        >
                          <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-rose-400 text-rose-400' : ''}`} />
                          <span>{currentLikes}</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ABA D: AMIGOS & CONEXÕES (VISUAL ABERTO NO PRETO PURO, SEM CAIXAS) */}
      {profileSectionTab === 'friends' && (
        <div className="animate-in fade-in duration-200">
          {/* Barra de busca limpa */}
          <div className="px-4 sm:px-6 pt-3.5 pb-2 flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Buscar membro por @nick..."
                value={memberSearchQuery}
                onChange={(e) => {
                  setMemberSearchQuery(e.target.value);
                  if (!e.target.value.trim() && hasSearched) {
                    handleClearSearch();
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleExecuteSearch();
                  }
                }}
                className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.09] focus:bg-white/[0.09] text-white text-xs sm:text-sm placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-amber-400/70 transition-colors"
              />
              {memberSearchQuery && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  aria-label="Limpar busca"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white p-1 cursor-pointer transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleExecuteSearch}
              disabled={!memberSearchQuery.trim() || isSearchingMember}
              className="h-10 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 active:scale-95 text-neutral-950 font-bold text-xs transition-colors disabled:opacity-40 disabled:pointer-events-none cursor-pointer flex items-center gap-1.5 shrink-0"
            >
              {isSearchingMember ? (
                <div className="w-3.5 h-3.5 border-2 border-neutral-950 border-t-transparent rounded-full animate-spin" />
              ) : (
                <span>Buscar</span>
              )}
            </button>
          </div>

          {hasSearched ? (
            <div className="px-4 sm:px-6 pt-2 animate-in fade-in duration-200">
              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <span className="text-xs text-neutral-400">
                  Resultados para <strong className="text-white">"{memberSearchQuery.trim()}"</strong>
                  <span aria-hidden="true"> · </span>
                  <span className="tabular-nums">{searchResults?.length || 0}</span>
                </span>
                <button
                  type="button"
                  onClick={handleClearSearch}
                  className="text-xs font-semibold text-amber-400 hover:text-amber-300 cursor-pointer"
                >
                  Limpar
                </button>
              </div>

              {!searchResults || searchResults.length === 0 ? (
                <div className="py-12 text-center space-y-1">
                  <p className="text-sm font-bold text-white">Nenhum membro encontrado</p>
                  <p className="text-xs text-neutral-500">
                    Tente digitar outra parte do @nick ou nome.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-white/10">
                  {searchResults.map((member) =>
                    renderMemberRow(member, { isFollowingMeBadge: true, showMutualBadge: true })
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="animate-in fade-in duration-200">
              {/* Sub-abas limpas com sublinhado: Destaques | Seguindo | Seguidores */}
              <div className="px-4 sm:px-6 flex items-center gap-5 border-b border-white/10 overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => setFriendsViewMode('hub')}
                  className={`py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    friendsViewMode === 'hub'
                      ? 'border-white text-white'
                      : 'border-transparent text-neutral-500 hover:text-neutral-300'
                  }`}
                >
                  Destaques
                </button>

                <button
                  type="button"
                  onClick={() => setFriendsViewMode('following_list')}
                  className={`py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                    friendsViewMode === 'following_list'
                      ? 'border-white text-white'
                      : 'border-transparent text-neutral-500 hover:text-neutral-300'
                  }`}
                >
                  Seguindo <span className="text-neutral-500 font-normal ml-0.5">{followingList.length}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFriendsViewMode('followers_list')}
                  className={`py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                    friendsViewMode === 'followers_list'
                      ? 'border-white text-white'
                      : 'border-transparent text-neutral-500 hover:text-neutral-300'
                  }`}
                >
                  Seguidores <span className="text-neutral-500 font-normal ml-0.5">{followerProfiles.length}</span>
                </button>
              </div>

              {/* Lista aberta em preto puro (sem caixas quadradas) */}
              <div className="px-4 sm:px-6">
                {friendsViewMode === 'hub' && (
                  visiblePopularMembers.length === 0 ? (
                    <div className="py-12 text-center text-xs text-neutral-500">
                      Nenhum outro membro em destaque no momento.
                    </div>
                  ) : (
                    <div className="divide-y divide-white/10">
                      {visiblePopularMembers.map((member) =>
                        renderMemberRow(member, { showMutualBadge: true })
                      )}
                    </div>
                  )
                )}

                {friendsViewMode === 'following_list' && (
                  isLoadingFollowed ? (
                    <div className="py-12 text-center text-xs text-neutral-500">
                      Carregando amigos...
                    </div>
                  ) : followedProfiles.length === 0 ? (
                    <div className="py-12 text-center space-y-2">
                      <p className="text-sm font-bold text-neutral-200">Você ainda não segue ninguém</p>
                      <button
                        type="button"
                        onClick={() => setFriendsViewMode('hub')}
                        className="text-xs font-semibold text-amber-400 hover:text-amber-300 cursor-pointer"
                      >
                        Ver membros em destaque →
                      </button>
                    </div>
                  ) : (
                    <div className="divide-y divide-white/10">
                      {followedProfiles.map((member) =>
                        renderMemberRow(member, { showMutualBadge: true })
                      )}
                    </div>
                  )
                )}

                {friendsViewMode === 'followers_list' && (
                  isLoadingFollowers ? (
                    <div className="py-12 text-center text-xs text-neutral-500">
                      Carregando seguidores...
                    </div>
                  ) : followerProfiles.length === 0 ? (
                    <div className="py-12 text-center space-y-1">
                      <p className="text-sm font-bold text-neutral-200">Nenhum seguidor ainda</p>
                      <p className="text-xs text-neutral-500">
                        Compartilhe seu perfil para ser acompanhado.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-white/10">
                      {followerProfiles.map((member) =>
                        renderMemberRow(member, { isFollowingMeBadge: true, followBackStyle: true })
                      )}
                    </div>
                  )
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAIS INTEGRADOS (EDITAR PERFIL, TOP 5, RESENHAS, INSÍGNIAS, VERSUS) */}
      {/* ========================================================================= */}
      {effectiveIsOwner && onUpdateProfile && (
        <>
          {/* Modal Editar Perfil (Caso não seja aberto o AvatarModal do header) */}
          <EditProfileModal
            isOpen={isEditProfileOpen}
            onClose={() => setIsEditProfileOpen(false)}
            profile={profile}
            userAnimes={animes}
            onSave={onUpdateProfile}
          />

          {/* Modal Editar Top 5 */}
          <EditTop5Modal
            isOpen={isEditTop5Open}
            onClose={() => setIsEditTop5Open(false)}
            userAnimes={animes}
            currentTop5Ids={
              (profile as any)?.top5AnimeIds || profile?.favoriteAnimeIds || []
            }
            onSave={async (newIds) => {
              await onUpdateProfile({
                ...profile,
                favoriteAnimeIds: newIds,
                ...({ top5AnimeIds: newIds } as any),
              });
            }}
          />

          {/* Modal Escrever Resenha */}
          <WriteReviewModal
            isOpen={isWriteReviewOpen}
            onClose={() => setIsWriteReviewOpen(false)}
            userAnimes={animes}
            userId={profile?.userId || currentUserId || 'anon'}
            userDisplayName={profile?.publicUsername || 'Otaku'}
            userNick={profile?.publicUsername}
            userAvatarUrl={profile?.customAvatarUrl}
            onReviewCreated={(newRev) => {
              setCurrentReviews((prev) => [newRev, ...prev.filter((r) => r.id !== newRev.id)]);
              if (!isVisiting) {
                setProfileUserReviews((prev) => [newRev, ...prev.filter((r) => r.id !== newRev.id)]);
              }
              if (onReviewCreated) onReviewCreated(newRev);
            }}
          />
        </>
      )}

      {/* Modal de Confirmação de Exclusão de Resenha */}
      {reviewToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-[#0a0a0f] border border-red-500/30 rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-3 rounded-2xl bg-red-500/15 border border-red-500/30 text-red-400 shrink-0">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-white">Excluir Resenha?</h3>
                <p className="text-xs text-slate-400">Esta ação não pode ser revertida</p>
              </div>
            </div>

            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Tem certeza que deseja apagar permanentemente sua resenha sobre{' '}
              <strong className="text-white font-bold">{reviewToDelete.animeTitle}</strong>?
            </p>

            {deleteReviewError && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{deleteReviewError}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isDeletingReview}
                onClick={() => {
                  setDeleteReviewError(null);
                  setReviewToDelete(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isDeletingReview}
                onClick={handleConfirmDeleteReview}
                className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-black text-xs transition-all shadow-lg shadow-red-600/20 cursor-pointer active:scale-95 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeletingReview ? 'Excluindo...' : 'Sim, Excluir Resenha'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Leitura Completa da Resenha (disponível no próprio perfil e no perfil de amigos) */}
      {selectedFullReview && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 animate-in fade-in"
          onClick={closeFullReview}
        >
          <div
            className="w-full max-w-xl max-h-[85vh] bg-[#0c0e15] border border-white/10 rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header do Modal */}
            <div className="p-3.5 sm:p-4 border-b border-white/10 flex items-center justify-between gap-3 bg-black/40">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-14 rounded-lg overflow-hidden bg-neutral-900 border border-white/10 shrink-0 shadow-sm">
                  {selectedFullReview.animeCoverUrl ? (
                    <img
                      src={selectedFullReview.animeCoverUrl}
                      alt={selectedFullReview.animeTitle}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-600">
                      <Film className="w-4 h-4" />
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-black text-white truncate leading-tight">
                    {selectedFullReview.animeTitle}
                  </h3>
                  <div className="flex items-center gap-1.5 mt-0.5 text-xs text-neutral-400">
                    <span className="font-semibold text-neutral-200 truncate">
                      {selectedFullReview.userDisplayName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {selectedFullReview.source === 'mal'
                        ? 'MAL'
                        : selectedFullReview.source === 'anilist'
                          ? 'AniList'
                          : 'WAnime'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0">{formatTimeAgo(selectedFullReview.createdAt)}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="flex items-center gap-1 text-amber-400 text-xs font-black tabular-nums">
                  <Star className="w-3.5 h-3.5 fill-amber-400" />
                  <span>{Number(selectedFullReview.rating).toFixed(1)}</span>
                </div>

                <button
                  type="button"
                  onClick={closeFullReview}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white transition-all cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Corpo do Texto Completo com scroll suave exclusivamente vertical */}
            <div className="p-4 sm:p-5 overflow-y-auto overflow-x-hidden space-y-3 flex-1 select-text w-full max-w-full">
              {selectedFullReview.hasSpoilers && !revealedSpoilers[selectedFullReview.id] ? (
                <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-2 text-center">
                  <AlertTriangle className="w-6 h-6 text-amber-400 mx-auto" />
                  <h4 className="text-xs font-bold text-amber-300">Esta resenha contém revelações do enredo (Spoilers)</h4>
                  <button
                    type="button"
                    onClick={() => toggleSpoiler(selectedFullReview.id)}
                    className="px-3 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-black text-xs cursor-pointer hover:bg-amber-300"
                  >
                    Revelar Resenha Completa
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  {(selectedFullReview.source === 'anilist' || selectedFullReview.source === 'mal') && translatingIds[selectedFullReview.id] && (
                    <span className="inline-block text-[11px] font-semibold text-sky-400">
                      Traduzindo resenha completa...
                    </span>
                  )}
                  <div className="break-words [overflow-wrap:anywhere] [word-break:break-word] whitespace-pre-wrap leading-relaxed text-xs sm:text-sm text-slate-200 w-full max-w-full overflow-hidden">
                    {((selectedFullReview.source === 'anilist' || selectedFullReview.source === 'mal') && translatedContents[selectedFullReview.id])
                      ? translatedContents[selectedFullReview.id]
                      : selectedFullReview.content}
                  </div>
                </div>
              )}
            </div>

            {/* Footer do Modal */}
            <div className="p-3 border-t border-white/10 flex items-center justify-between bg-black/40">
              <div className="flex items-center gap-2">
                {selectedFullReview.source === 'anilist' || selectedFullReview.source === 'mal' ? (
                  <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/[0.04] text-slate-400 tabular-nums">
                    <Heart className="w-3.5 h-3.5" />
                    <span>{reviewLikesCount[selectedFullReview.id] ?? (selectedFullReview.likesCount || 0)}</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={likingReviewIds.has(selectedFullReview.id)}
                    onClick={() => handleToggleLike(selectedFullReview)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer disabled:opacity-60 tabular-nums ${
                      (likedReviews[selectedFullReview.id] !== undefined
                        ? likedReviews[selectedFullReview.id]
                        : Boolean(auth.currentUser?.uid && selectedFullReview.likedBy?.includes(auth.currentUser.uid)))
                        ? 'bg-rose-500/20 border border-rose-500/40 text-rose-300'
                        : 'bg-white/[0.04] hover:bg-white/10 text-slate-300'
                    }`}
                  >
                    <Heart
                      className={`w-3.5 h-3.5 ${
                        (likedReviews[selectedFullReview.id] !== undefined
                          ? likedReviews[selectedFullReview.id]
                          : Boolean(auth.currentUser?.uid && selectedFullReview.likedBy?.includes(auth.currentUser.uid)))
                          ? 'fill-rose-400 text-rose-400'
                          : ''
                      }`}
                    />
                    <span>{reviewLikesCount[selectedFullReview.id] ?? (selectedFullReview.likesCount || 0)}</span>
                  </button>
                )}

                {checkIsMyReview(selectedFullReview) && (
                  <button
                    type="button"
                    onClick={() => setReviewToDelete(selectedFullReview)}
                    title="Excluir minha resenha"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-neutral-400 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Excluir</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={closeFullReview}
                className="px-4 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white font-bold text-xs transition-all cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Ver Todas as Insígnias (5 slots de capacidade máxima) */}
      <BadgesShowcaseModal
        isOpen={isBadgesModalOpen}
        onClose={() => setIsBadgesModalOpen(false)}
        allAchievements={allAchievements}
        currentEquippedIds={currentDisplayedProfile?.featuredBadges || []}
        isEditable={effectiveIsOwner}
        ownerLabel={!effectiveIsOwner ? displayedNickLabel : undefined}
        onSaveEquipped={
          effectiveIsOwner && onUpdateProfile
            ? async (equippedIds) => {
                await onUpdateProfile({
                  featuredBadges: equippedIds,
                });
              }
            : undefined
        }
      />

      {/* Modal de Comparação de Listas (Disparado pelo botão 'Comparar Listas' ao visitar perfil) */}
      {isVersusModalOpen && currentDisplayedProfile && (
        <CollectionVersusModal
          isOpen={isVersusModalOpen}
          onClose={() => setIsVersusModalOpen(false)}
          myProfile={profile}
          myAnimes={animes || []}
          myUserName={profile?.publicUsername || auth.currentUser?.displayName || 'Você'}
          myAvatar={profile?.customAvatarUrl || auth.currentUser?.photoURL || ''}
          friendProfile={currentDisplayedProfile}
          friendAnimes={currentDisplayedAnimes || []}
          friendUserName={currentDisplayedProfile.publicUsername || 'Amigo Otaku'}
          friendAvatar={currentDisplayedProfile.customAvatarUrl || ''}
          targetProfile={currentDisplayedProfile}
          targetAnimes={currentDisplayedAnimes || []}
          onAddAnimeToMyList={(animeData) => {
            if (onAddAnimeFromFriend) {
              onAddAnimeFromFriend(animeData as Anime);
            }
          }}
          onAddAnimeFromFriend={onAddAnimeFromFriend}
          onOpenAnimeDetail={onOpenAnimeDetail}
        />
      )}

      {/* Modal Exclusivo e Isolado da Coleção Completa (100% Dinâmico das APIs, sem status deduzidos) */}
      {selectedCollectionAnime && (
        <CollectionAnimeModal
          anime={selectedCollectionAnime}
          isOpen={Boolean(selectedCollectionAnime)}
          onClose={() => setSelectedCollectionAnime(null)}
          isOwner={effectiveIsOwner}
          onAddAnimeFromFriend={!effectiveIsOwner ? onAddAnimeFromFriend : undefined}
          onOpenInTracker={(animeId) => {
            setSelectedCollectionAnime(null);
            const found = animes.find((a) => a.id === animeId);
            if (found && onOpenAnimeDetail) {
              onOpenAnimeDetail(found);
            }
          }}
        />
      )}

      {/* Seletor rápido: Compartilhar Perfil ou Gerar Card (Stories) */}
      {isShareMenuOpen && (
        <div
          style={shareBackdropStyle}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={closeShareMenu}
          role="dialog"
          aria-modal="true"
          aria-label="Compartilhar ou gerar card do perfil"
        >
          <div
            style={shareSheetStyle}
            {...shareDragHandleProps}
            className="w-full sm:max-w-sm bg-[#09090b] sm:border sm:border-white/10 border-t border-white/10 rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl touch-none select-none"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="cursor-grab active:cursor-grabbing">
              <div className="flex justify-center pt-2.5 sm:hidden">
                <div className="w-10 h-1 rounded-full bg-white/20" />
              </div>
              <div className="px-5 py-3.5 flex items-center justify-between border-b border-white/[0.06]">
                <h3 className="text-sm font-bold text-white">Compartilhar perfil</h3>
                <button
                  type="button"
                  onClick={closeShareMenu}
                  aria-label="Fechar"
                  className="p-1.5 rounded-full hover:bg-white/10 text-neutral-400 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="divide-y divide-white/[0.06]">
              <button
                type="button"
                onClick={() => {
                  setIsShareMenuOpen(false);
                  handleShareProfile();
                }}
                className="w-full px-5 py-4 flex items-center gap-3.5 text-left hover:bg-white/[0.04] active:bg-white/[0.07] transition-colors cursor-pointer"
              >
                <div className="w-10 h-10 rounded-full bg-white/[0.06] flex items-center justify-center text-white shrink-0">
                  <Share2 className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="text-sm font-semibold text-white block">Compartilhar Perfil</span>
                  <span className="text-xs text-neutral-400 block truncate">
                    Enviar link ou copiar endereço do seu perfil
                  </span>
                </div>
                <ChevronRight className="w-4 h-4 text-neutral-600 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsShareMenuOpen(false);
                  onOpenSocialCard?.();
                }}
                className="w-full px-5 py-4 flex items-center gap-3.5 text-left hover:bg-white/[0.04] active:bg-white/[0.07] transition-colors cursor-pointer"
              >
                <div className="w-10 h-10 rounded-full bg-amber-400/10 flex items-center justify-center text-amber-400 shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="text-sm font-semibold text-white block">Card do Perfil (Stories)</span>
                  <span className="text-xs text-neutral-400 block truncate">
                    Gerar imagem vertical pronta para postar
                  </span>
                </div>
                <ChevronRight className="w-4 h-4 text-neutral-600 shrink-0" />
              </button>
            </div>
            <div className="h-3 sm:h-1" />
          </div>
        </div>
      )}
    </div>
  );
};
