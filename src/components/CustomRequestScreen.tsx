import {
  Camera,
  CheckCircle2,
  Clock,
  MapPin,
  MessageSquarePlus,
  Send,
  Store,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatNaira } from '../data/deliveryData';
import { isUuid } from '../lib/orders';
import { createCustomRequest, fetchCustomRequests } from '../lib/requests';
import {
  AuthUser,
  CustomFoodRequest,
  Restaurant,
  ScreenId,
} from '../types/delivery';
import { compressFoodPhoto } from '../utils/image';
import { MobileBottomNav } from './MobileBottomNav';
import { PlateImage } from './PlateImage';
import { Badge, Button, Card, EmptyState, Input, Select, Textarea } from './ui';

interface CustomRequestScreenProps {
  user: AuthUser;
  restaurants: Restaurant[];
  location: string;
  initialSellerId?: string;
  onNavigateScreen: (screen: ScreenId) => void;
  activeOrderCount: number;
  onRequestSent?: (kitchenName: string) => void;
}

export function CustomRequestScreen({
  user,
  restaurants,
  location,
  initialSellerId,
  onNavigateScreen,
  activeOrderCount,
  onRequestSent,
}: CustomRequestScreenProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const availableSellers = useMemo(
    () =>
      restaurants.filter(
        (r) => isUuid(r.id) && r.id !== user.sellerRestaurantId
      ),
    [restaurants, user.sellerRestaurantId]
  );

  const [selectedSellerId, setSelectedSellerId] = useState<string>(
    initialSellerId && availableSellers.some((r) => r.id === initialSellerId)
      ? initialSellerId
      : (availableSellers[0]?.id ?? '')
  );
  const [dishTitle, setDishTitle] = useState('');
  const [description, setDescription] = useState('');
  const [budgetNaira, setBudgetNaira] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState(
    user.buyerLandmark ? `${user.buyerLandmark}, ${location}` : location
  );
  const [photo, setPhoto] = useState('');
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [requests, setRequests] = useState<CustomFoodRequest[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(true);

  useEffect(() => {
    if (
      initialSellerId &&
      availableSellers.some((r) => r.id === initialSellerId)
    ) {
      setSelectedSellerId(initialSellerId);
    } else if (
      !selectedSellerId ||
      !availableSellers.some((r) => r.id === selectedSellerId)
    ) {
      setSelectedSellerId(availableSellers[0]?.id ?? '');
    }
  }, [initialSellerId, availableSellers, selectedSellerId]);

  useEffect(() => {
    setDeliveryAddress(
      user.buyerLandmark ? `${user.buyerLandmark}, ${location}` : location
    );
  }, [user.buyerLandmark, location]);

  const loadRequests = useCallback(async () => {
    setLoadingRequests(true);
    try {
      const list = await fetchCustomRequests();
      setRequests(list);
    } catch {
      // Leave existing requests if temporary error
    } finally {
      setLoadingRequests(false);
    }
  }, []);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const selectedSeller = availableSellers.find((r) => r.id === selectedSellerId);

  async function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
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
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSuccessMsg('');

    if (!selectedSellerId || !selectedSeller) {
      setError('Select the particular kitchen you want to send this request to.');
      return;
    }
    if (dishTitle.trim().length < 3) {
      setError('Enter the name of the dish you want (at least 3 characters).');
      return;
    }
    if (description.trim().length < 5) {
      setError('Describe what you want (ingredients, spice, portion).');
      return;
    }

    let parsedBudget: number | null = null;
    if (budgetNaira.trim()) {
      const num = Number(budgetNaira.replace(/,/g, '').trim());
      if (!Number.isFinite(num) || num < 0) {
        setError('Enter a valid Naira budget or leave it blank.');
        return;
      }
      parsedBudget = Math.round(num);
    }

    setSubmitting(true);
    try {
      await createCustomRequest({
        sellerId: selectedSellerId,
        dishTitle: dishTitle.trim(),
        description: description.trim(),
        photo: photo || undefined,
        budgetNaira: parsedBudget,
        deliveryAddress: deliveryAddress.trim(),
      });
      setDishTitle('');
      setDescription('');
      setBudgetNaira('');
      setPhoto('');
      setSuccessMsg(`Request sent directly to ${selectedSeller.name}!`);
      onRequestSent?.(selectedSeller.name);
      await loadRequests();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not send food request.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex h-full flex-col bg-bg">
      <div className="no-scrollbar flex-1 overflow-y-auto px-4 pt-5 pb-24 md:px-6 md:pt-8 md:pb-12">
        <div className="mx-auto max-w-2xl space-y-6">
          <div>
            <Badge variant="peach">Direct Kitchen Request</Badge>
            <h1 className="font-heading mt-2 text-2xl font-bold tracking-tight text-text-primary md:text-3xl">
              Ask a Kitchen for a Dish
            </h1>
            <p className="mt-1 text-sm text-text-secondary">
              Want something different that isn&apos;t on the menu? Choose a
              particular seller, attach a picture of what you want, and ask them
              directly.
            </p>
          </div>

          {availableSellers.length === 0 ? (
            <EmptyState
              emoji="🍲"
              title="No kitchens available yet"
              description="Once local kitchens register on ChopBellyFull, you can send custom food requests to any of them."
              actionLabel="Back to Home"
              onAction={() => onNavigateScreen('home')}
            />
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <Card padding="md" className="space-y-4">
                <Select
                  id="req-seller-select"
                  label="Choose Particular Seller / Kitchen"
                  value={selectedSellerId}
                  onChange={(e) => setSelectedSellerId(e.target.value)}
                >
                  {availableSellers.map((seller) => (
                    <option key={seller.id} value={seller.id}>
                      {seller.name} · {seller.area}
                    </option>
                  ))}
                </Select>

                {selectedSeller && (
                  <div className="flex items-center gap-3 rounded-[14px] border border-border-soft bg-bg p-3">
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-[10px] bg-primary-soft">
                      <PlateImage
                        src={selectedSeller.heroImageUrl}
                        alt={selectedSeller.name}
                        className="h-full w-full"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 truncate text-xs font-bold text-text-primary">
                        <Store className="h-3.5 w-3.5 shrink-0 text-primary" />
                        {selectedSeller.name}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-text-secondary">
                        <MapPin className="h-3 w-3 shrink-0 text-primary" />
                        {selectedSeller.address} · {selectedSeller.area}
                      </p>
                    </div>
                  </div>
                )}

                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-text-primary">
                      Picture of What You Want (Optional)
                    </span>
                    {photo && (
                      <button
                        type="button"
                        onClick={() => setPhoto('')}
                        className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-error hover:underline"
                      >
                        <X className="h-3 w-3" />
                        Remove
                      </button>
                    )}
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleFileSelected}
                    className="hidden"
                  />

                  {photo ? (
                    <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[14px] bg-primary-soft">
                      <PlateImage
                        src={photo}
                        alt="Requested food picture"
                        className="h-full w-full"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="absolute right-3 bottom-3 inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full bg-surface px-4 text-xs font-semibold text-text-primary shadow-md hover:bg-primary-soft"
                      >
                        <Upload className="h-3.5 w-3.5 text-primary" />
                        Change Photo
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isProcessingPhoto}
                      onClick={() => fileInputRef.current?.click()}
                      className="flex min-h-[120px] w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[14px] border-2 border-dashed border-border-soft bg-bg px-4 py-4 text-center transition-colors hover:border-primary hover:bg-primary-soft/35"
                    >
                      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-soft text-primary">
                        <Camera className="h-5 w-5" />
                      </span>
                      <span className="text-xs font-semibold text-text-primary">
                        {isProcessingPhoto
                          ? 'Preparing photo...'
                          : 'Attach a picture of the meal you want'}
                      </span>
                      <span className="text-[11px] text-text-secondary">
                        Sent privately to the selected seller only
                      </span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    id="req-dish-title"
                    label="What Dish Do You Want?"
                    type="text"
                    value={dishTitle}
                    onChange={(e) => setDishTitle(e.target.value)}
                    placeholder="e.g. Pounded Yam & Fresh Catfish"
                  />
                  <Input
                    id="req-budget"
                    label="Your Budget (₦, Optional)"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={100}
                    value={budgetNaira}
                    onChange={(e) => setBudgetNaira(e.target.value)}
                    placeholder="e.g. 5000"
                    className="tabular-nums-clean"
                  />
                </div>

                <Textarea
                  id="req-description"
                  label="Details for the Seller"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Tell this seller how you want it cooked, portion size, spice level, or delivery time..."
                />

                <Input
                  id="req-delivery-address"
                  label="Delivery Address"
                  type="text"
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="Your street & landmark"
                  icon={<MapPin className="h-4 w-4" />}
                />
              </Card>

              {successMsg && (
                <div className="flex items-center gap-2 rounded-[14px] bg-success/12 px-4 py-3 text-xs font-semibold text-success">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              {error && (
                <div className="rounded-[14px] bg-error/10 px-4 py-3 text-xs font-semibold text-error">
                  {error}
                </div>
              )}

              <Button type="submit" size="lg" fullWidth disabled={submitting}>
                <Send className="h-4 w-4" />
                {submitting
                  ? 'Sending to seller...'
                  : `Send Request to ${selectedSeller?.name ?? 'Seller'}`}
              </Button>
            </form>
          )}

          <div className="space-y-3 pt-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-heading text-lg font-bold text-text-primary">
                  Your Sent Requests ({requests.length})
                </h2>
                <p className="text-xs text-text-secondary">
                  Track responses from the sellers you messaged.
                </p>
              </div>
              <Button
                type="button"
                variant="soft"
                size="sm"
                onClick={loadRequests}
              >
                Refresh
              </Button>
            </div>

            {loadingRequests ? (
              <Card padding="md">
                <p className="text-sm text-text-secondary">
                  Loading your custom food requests...
                </p>
              </Card>
            ) : requests.length === 0 ? (
              <Card padding="md">
                <div className="flex items-center gap-3 text-text-secondary">
                  <MessageSquarePlus className="h-5 w-5 shrink-0 text-primary" />
                  <p className="text-xs">
                    You haven&apos;t asked any seller for a custom dish yet.
                  </p>
                </div>
              </Card>
            ) : (
              <div className="space-y-3">
                {requests.map((req) => (
                  <Card key={req.id} padding="md" className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 gap-3">
                        {req.photo_url && (
                          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-[12px] bg-primary-soft">
                            <PlateImage
                              src={req.photo_url}
                              alt={req.dish_title}
                              className="h-full w-full"
                            />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="font-heading truncate text-sm font-bold text-text-primary">
                            {req.dish_title}
                          </p>
                          <p className="mt-0.5 truncate text-xs font-semibold text-primary">
                            To: {req.kitchen_name} · {req.kitchen_area}
                          </p>
                          <p className="mt-1 text-xs text-text-secondary">
                            {req.description}
                          </p>
                        </div>
                      </div>

                      <Badge
                        variant={
                          req.status === 'accepted'
                            ? 'success'
                            : req.status === 'declined'
                              ? 'error'
                              : 'pending'
                        }
                        className="shrink-0"
                      >
                        {req.status === 'accepted' ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : req.status === 'declined' ? (
                          <XCircle className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )}
                        {req.status === 'pending'
                          ? 'Waiting'
                          : req.status === 'accepted'
                            ? 'Accepted'
                            : 'Declined'}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-text-secondary">
                      {req.budget_naira !== null && (
                        <span className="tabular-nums-clean font-semibold text-text-primary">
                          Budget: {formatNaira(req.budget_naira)}
                        </span>
                      )}
                      {req.delivery_address && (
                        <span className="truncate">
                          Deliver to: {req.delivery_address}
                        </span>
                      )}
                    </div>

                    {req.seller_note && (
                      <div className="rounded-[12px] bg-primary-soft/65 px-3 py-2 text-xs text-text-primary">
                        <span className="font-bold">Seller reply: </span>
                        {req.seller_note}
                      </div>
                    )}
                  </Card>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <MobileBottomNav
        activeNav="request"
        role={user.role}
        onSelect={(nav) => {
          if (nav === 'home' || nav === 'search') onNavigateScreen('home');
          if (nav === 'post') onNavigateScreen('post');
          if (nav === 'request') onNavigateScreen('request');
          if (nav === 'orders') onNavigateScreen('orders');
          if (nav === 'profile') onNavigateScreen('profile');
        }}
        orderCount={activeOrderCount}
        className="absolute right-0 bottom-0 left-0 md:hidden"
      />
    </div>
  );
}
