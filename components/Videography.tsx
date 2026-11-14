"use client";

import { useEffect, useState } from "react";
import { VideoCard } from "./VideoCard";
import { createClient } from "@/lib/supabase/client";

type VideoItem = {
    id: number;
    client_name: string;
    category: string;
    url: string;
    sort_order: number;
};

function getErrorMessage(error: unknown) {
    return error instanceof Error ? error.message : "Unknown error";
}

export default function Videography() {
    const supabase = createClient();

    const [videos, setVideos] = useState<VideoItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [isReordering, setIsReordering] = useState(false);

    async function handleSwap(sourceId: number, targetId: number) {
        if (sourceId === targetId) return;

        const sourceVideo = videos.find((video) => video.id === sourceId);
        const targetVideo = videos.find((video) => video.id === targetId);
        if (!sourceVideo || !targetVideo) {
            throw new Error("Unable to find both videos. Refresh the page and try again.");
        }

        setIsReordering(true);
        try {
            const { data: lastOrderedVideo, error: orderError } = await supabase
                .from('thumbnail_videos')
                .select('sort_order')
                .order('sort_order', { ascending: false, nullsFirst: false })
                .limit(1)
                .maybeSingle();

            if (orderError) {
                throw new Error(`Unable to check video order: ${orderError.message}`);
            }

            const maxOrder = lastOrderedVideo?.sort_order
                ?? Math.max(0, ...videos.map((video) => video.sort_order));
            const temporaryOrder = maxOrder + 1;
            if (!Number.isSafeInteger(temporaryOrder)) {
                throw new Error("Unable to create a temporary order value for this swap.");
            }

            async function updateOrder(id: number, sortOrder: number) {
                const { error } = await supabase
                    .from('thumbnail_videos')
                    .update({ sort_order: sortOrder })
                    .eq('id', id)
                    .select('id')
                    .single();

                if (error) throw new Error(error.message);
            }

            await updateOrder(sourceVideo.id, temporaryOrder);

            try {
                await updateOrder(targetVideo.id, sourceVideo.sort_order);
            } catch (swapError) {
                try {
                    await updateOrder(sourceVideo.id, sourceVideo.sort_order);
                } catch (rollbackError) {
                    throw new Error(
                        `Could not swap video order: ${getErrorMessage(swapError)}. Restoring the original order also failed: ${getErrorMessage(rollbackError)}. Refresh the page to reload the current order.`
                    );
                }
                throw swapError;
            }

            try {
                await updateOrder(sourceVideo.id, targetVideo.sort_order);
            } catch (swapError) {
                const rollbackErrors: string[] = [];
                try {
                    await updateOrder(targetVideo.id, targetVideo.sort_order);
                } catch (rollbackError) {
                    rollbackErrors.push(getErrorMessage(rollbackError));
                }
                try {
                    await updateOrder(sourceVideo.id, sourceVideo.sort_order);
                } catch (rollbackError) {
                    rollbackErrors.push(getErrorMessage(rollbackError));
                }

                if (rollbackErrors.length) {
                    throw new Error(
                        `Could not swap video order: ${getErrorMessage(swapError)}. Restoring the original order also failed: ${rollbackErrors.join("; ")}. Refresh the page to reload the current order.`
                    );
                }
                throw swapError;
            }

            setVideos((currentVideos) =>
                currentVideos
                    .map((video) => {
                        if (video.id === sourceVideo.id) {
                            return { ...video, sort_order: targetVideo.sort_order };
                        }
                        if (video.id === targetVideo.id) {
                            return { ...video, sort_order: sourceVideo.sort_order };
                        }
                        return video;
                    })
                    .sort((first, second) => first.sort_order - second.sort_order)
            );
        } finally {
            setIsReordering(false);
        }
    }

    useEffect(() => {
        async function loadVideos() {
            const { data, error } = await supabase
                .from('thumbnail_videos')
                .select("id, client_name, category, url,sort_order")
                .order("sort_order", { ascending: true });

            if (!error && data) {
                const orderedVideos = data
                    .map((video) => ({
                        ...video,
                        sort_order: video.sort_order > 0 ? video.sort_order : video.id,
                    }))
                    .sort((first, second) => first.sort_order - second.sort_order);
                setVideos(orderedVideos.length > 6 ? orderedVideos.slice(0, 5) : orderedVideos);
            }
            setLoading(false);
        }

        loadVideos();
    }, []);

    if (loading) {
        return (
            <div className="max-w-7xl mx-auto space-y-8 text-center">
                <h2 className={`font-light text-lg md:text-xl xl:text-2xl tracking-widest`}>
                    Videography
                </h2>
                <p className="text-gray-400">Loading videos...</p>
            </div>
        );
    }

    return (
        <div className="max-w-7xl mx-auto space-y-8">
            <h2 className={`font-light text-lg md:text-xl xl:text-2xl text-center tracking-widest`}>
                Video Production
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {videos.map((video) => (
                    <VideoCard
                        key={video.id}
                        video={video}
                        isReordering={isReordering}
                        onSwap={handleSwap}
                    />
                ))}
            </div>

        </div>
    );
}