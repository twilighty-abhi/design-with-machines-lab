import type { Lesson } from '../../../types/content.ts'
import { lesson as b8MethodEstimationDrills } from './b8/b8-method-estimation-drills.ts'
import { lesson as b8MethodCommunicating } from './b8/b8-method-communicating.ts'
import { lesson as b8DesignUrlShortener } from './b8/b8-design-url-shortener.ts'
import { lesson as b8DesignRateLimiter } from './b8/b8-design-rate-limiter.ts'
import { lesson as b8DesignKeyValueStore } from './b8/b8-design-key-value-store.ts'
import { lesson as b8DesignChat } from './b8/b8-design-chat.ts'
import { lesson as b8DesignNewsFeed } from './b8/b8-design-news-feed.ts'
import { lesson as b8DesignNotifications } from './b8/b8-design-notifications.ts'
import { lesson as b8DesignFileStorage } from './b8/b8-design-file-storage.ts'
import { lesson as b8DesignVideoStreaming } from './b8/b8-design-video-streaming.ts'
import { lesson as b8DesignSearchAutocomplete } from './b8/b8-design-search-autocomplete.ts'
import { lesson as b8DesignPayments } from './b8/b8-design-payments.ts'
import { lesson as b8DesignRideSharing } from './b8/b8-design-ride-sharing.ts'
import { lesson as b8DesignJobScheduler } from './b8/b8-design-job-scheduler.ts'
import { lesson as b8CritiqueDesignReview } from './b8/b8-critique-design-review.ts'
import { lesson as b8CritiqueCaseStudies } from './b8/b8-critique-case-studies.ts'

// Level b8 all remaining lessons (issue #14), in curriculum order.
export const lessons: Lesson[] = [
  b8MethodEstimationDrills,
  b8MethodCommunicating,
  b8DesignUrlShortener,
  b8DesignRateLimiter,
  b8DesignKeyValueStore,
  b8DesignChat,
  b8DesignNewsFeed,
  b8DesignNotifications,
  b8DesignFileStorage,
  b8DesignVideoStreaming,
  b8DesignSearchAutocomplete,
  b8DesignPayments,
  b8DesignRideSharing,
  b8DesignJobScheduler,
  b8CritiqueDesignReview,
  b8CritiqueCaseStudies,
]
