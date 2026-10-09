import "server-only";
import { router, publicProcedure, protectedProcedure, hostProcedure } from "./trpc";
import { z } from "zod";

export const appRouter = router({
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
