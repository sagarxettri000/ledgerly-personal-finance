import {
  Banknote,
  Briefcase,
  Car,
  Circle,
  CircleEllipsis,
  CirclePlus,
  Clapperboard,
  CreditCard,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  Laptop,
  PiggyBank,
  Receipt,
  ShoppingBag,
  Smartphone,
  Store,
  TrendingUp,
  Utensils,
  Wallet,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  banknote: Banknote,
  briefcase: Briefcase,
  car: Car,
  circle: Circle,
  "circle-ellipsis": CircleEllipsis,
  "circle-plus": CirclePlus,
  clapperboard: Clapperboard,
  "credit-card": CreditCard,
  gift: Gift,
  "graduation-cap": GraduationCap,
  "heart-pulse": HeartPulse,
  home: Home,
  landmark: Landmark,
  laptop: Laptop,
  "piggy-bank": PiggyBank,
  receipt: Receipt,
  "shopping-bag": ShoppingBag,
  smartphone: Smartphone,
  store: Store,
  "trending-up": TrendingUp,
  utensils: Utensils,
  wallet: Wallet,
};

export function CategoryIcon({
  name,
  className,
  size = 16,
}: {
  name: string;
  className?: string;
  size?: number;
}) {
  const Icon = ICONS[name] ?? Circle;
  return <Icon className={className} size={size} aria-hidden="true" />;
}
