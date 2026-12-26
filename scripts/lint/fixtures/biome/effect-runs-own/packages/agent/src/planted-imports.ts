// Planted: the same runs reached by another name.
import { Effect as Fx } from "effect";
import { runPromise as go } from "effect/Effect";
import { make } from "effect/ManagedRuntime";

// Left alone: the house import, and another module of the library.
import { Effect } from "effect";
import { chunksOf } from "effect/Array";

export const used = [Fx, go, make, Effect, chunksOf];
