import { renderCard } from "@/lib/cards/render";
import {
  AnnouncementCard,
  CalendarCard,
  CommissionCard,
  LeaderboardCard,
  LoyaltyCard,
  OwnerCard,
  PerformanceCard,
  PriceCard,
  ProfileCard,
  RecapCard,
  ResultCard,
} from "@/lib/cards/templates";
import type {
  AnnouncementCardData,
  CalendarCardData,
  CommissionCardData,
  LeaderboardCardData,
  LoyaltyCardData,
  OwnerCardData,
  PerformanceCardData,
  PriceCardData,
  ProfileCardData,
  RecapCardData,
  ResultCardData,
} from "@/lib/cards/types";

export const renderProfile = (data: ProfileCardData) => renderCard(<ProfileCard {...data} />, 900, 1100);
export const renderRecap = (data: RecapCardData) => renderCard(<RecapCard {...data} />, 900, 1200);
export const renderCalendar = (data: CalendarCardData) => renderCard(<CalendarCard {...data} />, 900, 1180);
export const renderAnnouncement = (data: AnnouncementCardData) => renderCard(<AnnouncementCard {...data} />, 1080, 720);
export const renderPerformance = (data: PerformanceCardData) => renderCard(<PerformanceCard {...data} />, 1080, 760);
export const renderLeaderboard = (data: LeaderboardCardData) => renderCard(<LeaderboardCard {...data} />, 900, 1100);
export const renderCommission = (data: CommissionCardData) => renderCard(<CommissionCard {...data} />, 1080, 720);
export const renderPrice = (data: PriceCardData) => renderCard(<PriceCard {...data} />, 1080, 720);
export const renderLoyalty = (data: LoyaltyCardData) => renderCard(<LoyaltyCard {...data} />, 900, 980);
export const renderOwner = (data: OwnerCardData) => renderCard(<OwnerCard {...data} />, 1080, 760);
export const renderResult = (data: ResultCardData) => renderCard(<ResultCard {...data} />, 1080, 720);
