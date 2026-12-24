import {
  DEFAULT_IMAGE_PROVIDER,
  IMAGE_PROVIDERS,
  type ImageProviderId,
} from "@cawco/core/image-generation";
import type { AgentPorts } from "../agent-ports";
import { antigravity } from "./antigravity";
import { chatgpt } from "./chatgpt";
import { geminiApi } from "./gemini-api";
import type { ImageProvider } from "./provider";

/** Every provider by its id: a provider is added here and in core's IMAGE_PROVIDERS, and nowhere else. */
const PROVIDERS: Readonly<Record<ImageProviderId, ImageProvider>> = {
  chatgpt,
  antigravity,
  "gemini-api": geminiApi,
};

/** The provider a call asked for, or the default when it named none. */
export const imageProvider = (
  id: ImageProviderId = DEFAULT_IMAGE_PROVIDER
): ImageProvider => PROVIDERS[id];

/**
 * The providers but `id` that can make an image from `references`
 * references on this machine now, by their own pre-flight, which spends
 * nothing: what a refusal of `id`'s sends the caller to. One whose
 * pre-flight fails is not among them, its failure said on the log.
 */
export const otherProvidersReady = async (
  id: ImageProviderId,
  references: number,
  ports: Pick<AgentPorts, "borrowAsk">
): Promise<ImageProviderId[]> => {
  const ready = await Promise.all(
    IMAGE_PROVIDERS.filter(
      (one) => one !== id && PROVIDERS[one].references >= references
    ).map(async (one) => {
      const answer = await PROVIDERS[one]
        .readiness(ports)
        .catch((error: unknown) => {
          console.warn(
            `[image] whether ${one} can make images here was not read: ${error instanceof Error ? error.message : String(error)}`
          );
        });
      return answer?.ready ? [one] : [];
    })
  );
  return ready.flat();
};
