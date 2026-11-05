import "server-only";
import { router, publicProcedure, protectedProcedure, hostProcedure } from "./trpc";
import { z } from "zod";
import { ticketsRouter } from "./routers/tickets";
import { eventsRouter } from "./routers/events";
import { usersRouter } from "./routers/users";
import { commentsRouter } from "./routers/comments";
import { announcementsRouter } from "./routers/announcements";

export const appRouter = router({
  users: usersRouter,
  tickets: ticketsRouter,
  events: eventsRouter,
  comments: commentsRouter,
  announcements: announcementsRouter,
  healthCheck: publicProcedure.query(() => {
    return { status: "ok" };
  }),

  // Minimal test procedure to verify authentication context
  protectedCheck: protectedProcedure.query(({ ctx }) => {
    return { uid: ctx.user.uid };
  }),

  // Minimal test procedure to verify event-host authorization middleware
  hostCheck: hostProcedure
    .input(z.object({ eventId: z.string() }))
    .query(({ ctx, input }) => {
      return { status: "authorized", eventId: input.eventId, uid: ctx.user.uid };
    }),
});

export type AppRouter = typeof appRouter;
