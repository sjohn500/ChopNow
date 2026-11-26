import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock,
  MapPin,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  Store,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  ChangeEvent,
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { isUuid } from '../lib/orders';
import {
  createCustomRequest,
  deleteCustomRequest,
  fetchCustomRequests,
  replaceCustomRequestPhoto,
} from '../lib/requests';
import {
  AuthUser,
  CustomFoodRequest,
  Restaurant,
  ScreenId,
} from '../types/delivery';
import { compressFoodPhoto } from '../utils/image';
import { MobileBottomNav } from './MobileBottomNav';
import { PlateImage } from './PlateImage';
import { Button, Card, EmptyState, Input } from './ui';

interface CustomRequestScreenProps {
  user: AuthUser;
  restaurants: Restaurant[];
  location: string;
  initialSellerId?: string;
  onClearInitialSeller?: () => void;
  onOpenSellerMenu?: (restaurant: Restaurant) => void;
  onNavigateScreen: (screen: ScreenId) => void;
  activeOrderCount: number;
  onRequestSent?: (kitchenName: string) => void;
}

function formatMessageTime(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-NG', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function CustomRequestScreen({
  user,
  restaurants,
  location,
  initialSellerId,
  onClearInitialSeller,
  onOpenSellerMenu,
  onNavigateScreen,
  activeOrderCount,
  onRequestSent,
}: CustomRequestScreenProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceFileInputRef = useRef<HTMLInputElement>(null);

  const availableSellers = useMemo(
    () =>
      restaurants.filter(
        (r) => isUuid(r.id) && r.id !== user.sellerRestaurantId
      ),
    [restaurants, user.sellerRestaurantId]
  );

  const [selectedSellerId, setSelectedSellerId] = useState<string>(() =>
    initialSellerId && availableSellers.some((r) => r.id === initialSellerId)
      ? initialSellerId
      : ''
  );
  const [sellerSearch, setSellerSearch] = useState('');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState('');
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [replacingRequestId, setReplacingRequestId] = useState<string | null>(
    null
  );
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);

  const [requests, setRequests] = useState<CustomFoodRequest[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (
      initialSellerId &&
      availableSellers.some((r) => r.id === initialSellerId)
    ) {
      setSelectedSellerId(initialSellerId);
    } else if (!initialSellerId) {
      setSelectedSellerId('');
    }
  }, [initialSellerId, availableSellers]);

  const loadRequests = useCallback(async (silent = false) => {
    if (!silent) setLoadingRequests(true);
    else setRefreshing(true);
    try {
      const list = await fetchCustomRequests();
      setRequests(list);
    } catch {
      // Keep existing thread if offline temporarily
    } finally {
      setLoadingRequests(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadRequests(false);
    const timer = window.setInterval(() => {
      loadRequests(true);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [loadRequests]);

  const selectedSeller = useMemo(
    () => availableSellers.find((r) => r.id === selectedSellerId) ?? null,
    [availableSellers, selectedSellerId]
  );

  const filteredSellers = useMemo(() => {
    const q = sellerSearch.trim().toLowerCase();
    if (!q) return availableSellers;
    return availableSellers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.area.toLowerCase().includes(q) ||
        s.address.toLowerCase().includes(q)
    );
  }, [availableSellers, sellerSearch]);

  // Group requests by seller ID (requests arrive newest-first from backend)
  const requestsBySeller = useMemo(() => {
    const grouped: Record<string, CustomFoodRequest[]> = {};
    for (const req of requests) {
      if (!grouped[req.seller_id]) grouped[req.seller_id] = [];
      grouped[req.seller_id].push(req);
    }
    return grouped;
  }, [requests]);

  // Chronological thread (oldest -> newest) for the selected seller
  const sellerThread = useMemo(() => {
    if (!selectedSeller) return [];
    const list = requestsBySeller[selectedSeller.id] ?? [];
    return [...list].sort(
      (a, b) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
  }, [requestsBySeller, selectedSeller]);

  const recentRepliedRequests = useMemo(
    () => requests.filter((r) => Boolean(r.seller_note) || r.status !== 'pending').slice(0, 3),
    [requests]
  );

  function handleSelectSeller(sellerId: string) {
    setError('');
    setSuccessMsg('');
    setSelectedSellerId(sellerId);
  }

  function handleBackToAllSellers() {
    setError('');
    setSuccessMsg('');
    setSelectedSellerId('');
    onClearInitialSeller?.();
  }

  async function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSuccessMsg('');
    setIsProcessingPhoto(true);
    try {
      const compressed = await compressFoodPhoto(file);
      setPhoto(compressed);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not process food picture.'
      );
    } finally {
      setIsProcessingPhoto(false);
      e.target.value = '';
    }
  }

  function handleClearDraftPhoto() {
    setPhoto('');
    setError('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  function handleStartReplaceSentPhoto(requestId: string) {
    setError('');
    setSuccessMsg('');
    setReplacingRequestId(requestId);
    replaceFileInputRef.current?.click();
  }

  async function handleReplaceSentFileSelected(
    e: ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    const targetId = replacingRequestId;
    e.target.value = '';
    if (!file || !targetId) {
      setReplacingRequestId(null);
      return;
    }

    setError('');
    setSuccessMsg('');
    setBusyRequestId(targetId);
    try {
      const compressed = await compressFoodPhoto(file);
      const updated = await replaceCustomRequestPhoto(targetId, compressed);
      setRequests((prev) =>
        prev.map((r) => (r.id === updated.id ? updated : r))
      );
      setSuccessMsg('Picture replaced!');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not replace picture.'
      );
    } finally {
      setBusyRequestId(null);
      setReplacingRequestId(null);
    }
  }

  async function handleDeleteSentRequest(requestId: string) {
    if (busyRequestId) return;
    setError('');
    setSuccessMsg('');
    setBusyRequestId(requestId);
    try {
      await deleteCustomRequest(requestId);
      setRequests((prev) => prev.filter((r) => r.id !== requestId));
      setSuccessMsg('Picture message deleted.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not delete picture.'
      );
    } finally {
      setBusyRequestId(null);
    }
  }

  async function handleSendToSeller(e: FormEvent) {
    e.preventDefault();
    if (submitting || !selectedSeller) return;
    setError('');
    setSuccessMsg('');

    const cleanNote = note.trim();
    if (!photo && cleanNote.length < 2) {
      setError('Attach a food picture or write a quick message first.');
      return;
    }

    const defaultAddress = user.buyerLandmark
      ? `${user.buyerLandmark}, ${location}`
      : location;

    setSubmitting(true);
    try {
      await createCustomRequest({
        sellerId: selectedSeller.id,
        description: cleanNote || undefined,
        photo: photo || undefined,
        deliveryAddress: defaultAddress,
      });
      setNote('');
      setPhoto('');
      setSuccessMsg(`Sent to ${selectedSeller.name}!`);
      onRequestSent?.(selectedSeller.name);
      await loadRequests(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not send to this seller.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex h-full flex-col bg-bg">
      <div className="no-scrollbar flex-1 overflow-y-auto px-4 pt-5 pb-28 md:px-6 md:pt-8 md:pb-12">
        <div className="mx-auto max-w-4xl">
          {!selectedSeller ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="font-heading text-2xl font-bold tracking-tight text-text-primary md:text-3xl">
                    All Sellers
                  </h1>
                  <p className="mt-1 max-w-xl text-sm text-text-secondary">
                    Tap any seller name below to open their page, send a picture
                    of the food you want, and get their reply right here.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="soft"
                  size="sm"
                  onClick={() => loadRequests(true)}
                  disabled={refreshing}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
                  />
                  Refresh
                </Button>
              </div>

              {availableSellers.length === 0 ? (
                <EmptyState
                  emoji="🍲"
                  title="No kitchens available yet"
                  description="Once sellers open their kitchens on ChopBellyFull, you can click any seller name and send them a food picture."
                  actionLabel="Back to Home"
                  onAction={() => onNavigateScreen('home')}
                />
              ) : (
                <>
                  <Input
                    id="seller-directory-search"
                    type="search"
                    value={sellerSearch}
                    onChange={(e) => setSellerSearch(e.target.value)}
                    placeholder="Search seller or kitchen name..."
                    icon={<Search className="h-4 w-4" />}
                  />

                  {filteredSellers.length === 0 ? (
                    <Card padding="md">
                      <p className="text-sm text-text-secondary">
                        No seller matches &ldquo;{sellerSearch}&rdquo;. Clear
                        your search to see all kitchens.
                      </p>
                    </Card>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {filteredSellers.map((seller) => {
                        const thread = requestsBySeller[seller.id] ?? [];
                        const latest = thread[0];
                        return (
                          <button
                            key={seller.id}
                            type="button"
                            onClick={() => handleSelectSeller(seller.id)}
                            className="flex min-h-[76px] w-full cursor-pointer items-center justify-between gap-3 rounded-[18px] border border-border-soft bg-surface p-3.5 text-left transition-colors duration-150 hover:border-primary hover:bg-primary-soft/25"
                          >
                            <div className="flex min-w-0 items-center gap-3.5">
                              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-[12px] bg-primary-soft">
                                <PlateImage
                                  src={seller.heroImageUrl}
                                  alt={seller.name}
                                  className="h-full w-full"
                                />
                              </div>
                              <div className="min-w-0">
                                <p className="font-heading truncate text-sm font-bold text-text-primary md:text-base">
                                  {seller.name}
                                </p>
                                <p className="mt-0.5 truncate text-xs text-text-secondary">
                                  <span>{seller.area}</span>
                                  <span aria-hidden="true"> · </span>
                                  <span className="tabular-nums-clean">
                                    {seller.menu.length}{' '}
                                    {seller.menu.length === 1
                                      ? 'plate'
                                      : 'plates'}
                                  </span>
                                  {thread.length > 0 && (
                                    <>
                                      <span aria-hidden="true"> · </span>
                                      <span className="tabular-nums-clean font-semibold text-primary-dark">
                                        {thread.length}{' '}
                                        {thread.length === 1
                                          ? 'message'
                                          : 'messages'}
                                      </span>
                                    </>
                                  )}
                                </p>
                                {latest?.seller_note ? (
                                  <p className="mt-1 truncate text-xs font-medium text-success">
                                    Seller reply: {latest.seller_note}
                                  </p>
                                ) : latest ? (
                                  <p className="mt-1 truncate text-xs text-text-secondary">
                                    {latest.status === 'pending'
                                      ? 'Waiting for seller reply'
                                      : latest.status === 'accepted'
                                        ? 'Seller accepted your request'
                                        : 'Seller declined'}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                            <ChevronRight className="h-5 w-5 shrink-0 text-text-secondary" />
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {recentRepliedRequests.length > 0 && (
                    <div className="space-y-3 border-t border-border-soft pt-5">
                      <h2 className="font-heading text-base font-bold text-text-primary">
                        Recent Seller Replies
                      </h2>
                      <div className="space-y-2.5">
                        {recentRepliedRequests.map((req) => (
                          <button
                            key={req.id}
                            type="button"
                            onClick={() => handleSelectSeller(req.seller_id)}
                            className="flex min-h-[56px] w-full cursor-pointer items-center justify-between gap-3 rounded-[14px] border border-border-soft bg-surface px-4 py-3 text-left transition-colors hover:border-primary"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold text-text-primary">
                                {req.kitchen_name}
                                <span className="font-normal text-text-secondary">
                                  {' '}
                                  ·{' '}
                                  {req.status === 'accepted'
                                    ? 'Accepted'
                                    : req.status === 'declined'
                                      ? 'Declined'
                                      : 'Replied'}
                                </span>
                              </p>
                              <p className="mt-0.5 truncate text-xs text-text-secondary">
                                {req.seller_note || req.dish_title}
                              </p>
                            </div>
                            <ChevronRight className="h-4 w-4 shrink-0 text-text-secondary" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="mx-auto max-w-2xl space-y-5">
              {/* Seller page top header */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-soft pb-4">
                <div className="flex min-w-0 items-center gap-3">
                  <button
                    type="button"
                    onClick={handleBackToAllSellers}
                    aria-label="Back to all sellers"
                    className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border-soft bg-surface text-text-primary transition-colors hover:bg-primary-soft"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>

                  <div className="h-12 w-12 shrink-0 overflow-hidden rounded-[12px] bg-primary-soft">
                    <PlateImage
                      src={selectedSeller.heroImageUrl}
                      alt={selectedSeller.name}
                      className="h-full w-full"
                    />
                  </div>

                  <div className="min-w-0">
                    <h1 className="font-heading flex items-center gap-1.5 truncate text-lg font-bold text-text-primary md:text-xl">
                      <Store className="h-4 w-4 shrink-0 text-primary" />
                      <span className="truncate">{selectedSeller.name}</span>
                    </h1>
                    <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-text-secondary">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
                      <span className="truncate">{selectedSeller.area}</span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {onOpenSellerMenu && (
                    <Button
                      type="button"
                      variant="soft"
                      size="sm"
                      onClick={() => onOpenSellerMenu(selectedSeller)}
                    >
                      View Menu
                    </Button>
                  )}
                  <button
                    type="button"
                    onClick={() => loadRequests(true)}
                    aria-label="Refresh seller replies"
                    className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-border-soft bg-surface text-text-secondary transition-colors hover:bg-primary-soft hover:text-text-primary"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
                    />
                  </button>
                </div>
              </div>

              {/* Conversation / Picture & Reply Thread inside this Seller's Page */}
              <div className="space-y-3">
                {loadingRequests ? (
                  <Card padding="md">
                    <p className="text-sm text-text-secondary">
                      Loading your messages with {selectedSeller.name}...
                    </p>
                  </Card>
                ) : sellerThread.length === 0 ? (
                  <Card padding="md" className="space-y-2 text-center">
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-primary-soft text-primary">
                      <MessageSquare className="h-5 w-5" />
                    </div>
                    <p className="font-heading text-sm font-bold text-text-primary">
                      Ask {selectedSeller.name} directly
                    </p>
                    <p className="mx-auto max-w-md text-xs text-text-secondary">
                      No long form needed. Attach or snap a picture of the food
                      you want below and send it. {selectedSeller.name} will
                      reply right here on this page.
                    </p>
                  </Card>
                ) : (
                  <div className="space-y-4">
                    <input
                      ref={replaceFileInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleReplaceSentFileSelected}
                      className="hidden"
                    />

                    {sellerThread.map((req) => {
                      const isBusy = busyRequestId === req.id;
                      return (
                        <div key={req.id} className="space-y-2">
                          {/* Buyer's sent food picture / note */}
                          <div className="ml-auto max-w-[90%] rounded-[18px] rounded-br-[6px] bg-primary-soft/80 p-3.5 text-text-primary sm:max-w-[78%]">
                            {req.photo_url && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewPhotoUrl(req.photo_url ?? null)
                                }
                                className="mb-2 block w-full cursor-pointer overflow-hidden rounded-[12px] bg-surface"
                              >
                                <PlateImage
                                  src={req.photo_url}
                                  alt={req.dish_title}
                                  className="aspect-[4/3] w-full object-cover"
                                />
                              </button>
                            )}

                            {req.description && (
                              <p className="text-sm font-medium text-text-primary">
                                {req.description}
                              </p>
                            )}

                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                              <p className="text-[11px] text-text-secondary">
                                You · {formatMessageTime(req.created_at)}
                              </p>

                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    handleStartReplaceSentPhoto(req.id)
                                  }
                                  className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full bg-surface px-3 text-[11px] font-semibold text-text-primary transition-colors hover:bg-primary/25 disabled:opacity-50"
                                >
                                  <Upload className="h-3 w-3 text-primary-dark" />
                                  {isBusy && replacingRequestId === req.id
                                    ? 'Replacing...'
                                    : req.photo_url
                                      ? 'Replace Picture'
                                      : 'Add Picture'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    handleDeleteSentRequest(req.id)
                                  }
                                  className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full bg-surface px-3 text-[11px] font-semibold text-error transition-colors hover:bg-error/10 disabled:opacity-50"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              </div>
                            </div>
                          </div>

                        {/* Seller's in-app reply */}
                        <div className="mr-auto max-w-[90%] rounded-[18px] rounded-bl-[6px] border border-border-soft bg-surface p-3.5 sm:max-w-[78%]">
                          <div className="flex items-center gap-1.5 text-xs font-bold">
                            {req.status === 'accepted' ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />
                                <span className="text-success">
                                  {selectedSeller.name} · Accepted
                                </span>
                              </>
                            ) : req.status === 'declined' ? (
                              <>
                                <XCircle className="h-3.5 w-3.5 shrink-0 text-error" />
                                <span className="text-error">
                                  {selectedSeller.name} · Unavailable
                                </span>
                              </>
                            ) : (
                              <>
                                <Clock className="h-3.5 w-3.5 shrink-0 text-primary-dark" />
                                <span className="text-text-secondary">
                                  Waiting for {selectedSeller.name} to reply...
                                </span>
                              </>
                            )}
                          </div>

                          {req.seller_note && (
                            <p className="mt-1.5 text-sm text-text-primary">
                              {req.seller_note}
                            </p>
                          )}

                          {req.updated_at && req.status !== 'pending' && (
                            <p className="mt-1.5 text-[11px] text-text-secondary">
                              {formatMessageTime(req.updated_at)}
                            </p>
                          )}
                        </div>
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Simple Send Food Picture Composer (No Form!) */}
              <form
                onSubmit={handleSendToSeller}
                className="space-y-3 rounded-[20px] border border-border-soft bg-surface p-4"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleFileSelected}
                  className="hidden"
                />

                {photo && (
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="relative inline-block overflow-hidden rounded-[14px] border border-border-soft bg-primary-soft">
                      <img
                        src={photo}
                        alt="Food picture ready to send"
                        className="h-32 w-44 object-cover"
                      />
                      <button
                        type="button"
                        aria-label="Delete food picture"
                        onClick={handleClearDraftPhoto}
                        className="absolute top-1.5 right-1.5 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-text-primary/80 text-bg hover:bg-error"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isProcessingPhoto || submitting}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full border border-border-soft bg-bg px-3.5 text-xs font-semibold text-text-primary hover:bg-primary-soft"
                      >
                        <Upload className="h-3.5 w-3.5 text-primary-dark" />
                        Replace
                      </button>
                      <button
                        type="button"
                        disabled={isProcessingPhoto || submitting}
                        onClick={handleClearDraftPhoto}
                        className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full border border-error/25 bg-error/8 px-3.5 text-xs font-semibold text-error hover:bg-error/15"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    disabled={isProcessingPhoto || submitting}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-[46px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full border border-border-soft bg-primary-soft px-4 text-xs font-semibold whitespace-nowrap text-text-primary transition-colors hover:bg-primary/35 disabled:opacity-50"
                  >
                    <Camera className="h-4 w-4 text-primary-dark" />
                    {isProcessingPhoto
                      ? 'Preparing...'
                      : photo
                        ? 'Replace Picture'
                        : 'Send Food Picture'}
                  </button>

                  <input
                    id="seller-quick-note"
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={`Optional note for ${selectedSeller.name}...`}
                    className="min-h-[46px] flex-1 rounded-full border border-border-soft bg-bg px-4 text-sm text-text-primary outline-none transition-colors placeholder:text-text-secondary focus:border-primary"
                  />

                  <Button
                    type="submit"
                    size="md"
                    disabled={
                      submitting ||
                      isProcessingPhoto ||
                      (!photo && note.trim().length < 2)
                    }
                    className="min-h-[46px] shrink-0 whitespace-nowrap"
                  >
                    <Send className="h-4 w-4" />
                    {submitting ? 'Sending...' : 'Send'}
                  </Button>
                </div>

                {successMsg && (
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-success">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{successMsg}</span>
                  </p>
                )}

                {error && (
                  <p className="text-xs font-semibold text-error">{error}</p>
                )}
              </form>
            </div>
          )}
        </div>
      </div>

      {previewPhotoUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-text-primary/80 p-4 backdrop-blur-xs"
          onClick={() => setPreviewPhotoUrl(null)}
        >
          <div
            className="relative max-h-[88vh] max-w-xl overflow-hidden rounded-[20px] bg-surface p-2"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              aria-label="Close food picture preview"
              onClick={() => setPreviewPhotoUrl(null)}
              className="absolute top-3 right-3 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-text-primary/80 text-bg hover:bg-text-primary"
            >
              <X className="h-5 w-5" />
            </button>
            <PlateImage
              src={previewPhotoUrl}
              alt="Full food picture"
              className="max-h-[82vh] w-full rounded-[14px] object-contain"
            />
          </div>
        </div>
      )}

      <MobileBottomNav
        activeNav="request"
        role={user.role}
        onSelect={(nav) => {
          if (nav === 'home' || nav === 'search') onNavigateScreen('home');
          if (nav === 'post') onNavigateScreen('post');
          if (nav === 'request') {
            handleBackToAllSellers();
            onNavigateScreen('request');
          }
          if (nav === 'orders') onNavigateScreen('orders');
          if (nav === 'profile') onNavigateScreen('profile');
        }}
        orderCount={activeOrderCount}
        className="absolute right-0 bottom-0 left-0 md:hidden"
      />
    </div>
  );
}
