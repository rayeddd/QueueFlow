import "server-only";
import { router, publicProcedure } from "./trpc";
import { ticketsRouter } from "./routers/tickets";
import { eventsRouter } from "./routers/events";
import { usersRouter } from "./routers/users";
import { commentsRouter } from "./routers/comments";
import { announcementsRouter } from "./routers/announcements";
import { ratingsRouter } from "./routers/ratings";
import { notificationsRouter } from "./routers/notifications";

export const appRouter = router({
  users: usersRouter,
  tickets: ticketsRouter,
  events: eventsRouter,
  comments: commentsRouter,
  announcements: announcementsRouter,
  ratings: ratingsRouter,
  notifications: notificationsRouter,
  healthCheck: publicProcedure.query(() => {
    return { status: "ok" };
  }),
});

export type AppRouter = typeof appRouter;
