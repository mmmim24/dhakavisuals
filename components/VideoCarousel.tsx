'use client';

import { useState, useEffect, type DragEvent } from 'react';
import { createClient } from '@/lib/supabase/client';
import { GripVertical, Trash, SquarePen } from 'lucide-react';
import EditModal, { EditableVideo } from './EditVideoModal';
import { Toaster, toast } from 'react-hot-toast';

type Video = EditableVideo & {
    sort_order: number;
};

interface VideoCarouselProps {
    videos: Video[];
}

export default function VideoCarousel({ videos }: VideoCarouselProps) {

    const supabase = createClient();
    const [isAdmin, setIsAdmin] = useState(false);
    const [videoItems, setVideoItems] = useState(videos);
    const [editingVideo, setEditingVideo] = useState<Video | null>(null);

    const [currentIndex, setCurrentIndex] = useState(0);
    const [itemsPerPage, setItemsPerPage] = useState(1);
    const [isReordering, setIsReordering] = useState(false);
    const [isDragging, setIsDragging] = useState(false);
    const [dropTargetId, setDropTargetId] = useState<number | null>(null);

    function handleDragStart(event: DragEvent<HTMLButtonElement>, id: number) {
        if (!isAdmin || isReordering) {
            event.preventDefault();
            return;
        }

        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', String(id));
        const bounds = event.currentTarget.getBoundingClientRect();
        event.dataTransfer.setDragImage(event.currentTarget, bounds.width / 2, bounds.height / 2);
        setIsDragging(true);
    }

    function handleDragOver(event: DragEvent<HTMLDivElement>, id: number) {
        if (!isAdmin || isReordering) return;

        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setDropTargetId(id);
    }

    async function handleDrop(event: DragEvent<HTMLDivElement>, targetId: number) {
        event.preventDefault();
        event.stopPropagation();
        setDropTargetId(null);

        if (!isAdmin || isReordering) return;

        const sourceId = Number(event.dataTransfer.getData('text/plain'));
        if (!Number.isSafeInteger(sourceId) || sourceId <= 0) {
            toast.error('Unable to identify the video being moved.');
            return;
        }
        if (sourceId === targetId) return;

        const sourceVideo = videoItems.find((video) => video.id === sourceId);
        const targetVideo = videoItems.find((video) => video.id === targetId);
        if (!sourceVideo || !targetVideo) {
            toast.error('Unable to find both videos. Refresh the page and try again.');
            return;
        }

        setIsReordering(true);
        try {
            const { data: lastOrderedVideo, error: orderError } = await supabase
                .from('videos')
                .select('sort_order')
                .order('sort_order', { ascending: false, nullsFirst: false })
                .limit(1)
                .maybeSingle();

            if (orderError) {
                throw new Error(`Unable to check video order: ${orderError.message}`);
            }

            const maxOrder = lastOrderedVideo?.sort_order
                ?? Math.max(0, ...videoItems.map((video) => video.sort_order));
            const temporaryOrder = maxOrder + 1;
            if (!Number.isSafeInteger(temporaryOrder)) {
                throw new Error('Unable to create a temporary order value for this swap.');
            }

            async function updateOrder(id: number, sortOrder: number) {
                const { error } = await supabase
                    .from('videos')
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
                        `Could not swap video order: ${getErrorMessage(swapError)}. Restoring the original order also failed: ${rollbackErrors.join('; ')}. Refresh the page to reload the current order.`
                    );
                }
                throw swapError;
            }

            setVideoItems((currentVideos) =>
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
            toast.success('Video order updated');
        } catch (swapError) {
            toast.error(getErrorMessage(swapError));
        } finally {
            setIsReordering(false);
        }
    }

    function getErrorMessage(error: unknown) {
        return error instanceof Error ? error.message : 'Unknown error';
    }

    // Handle window resize to determine visible items
    useEffect(() => {
        const updateItemsPerPage = () => {
            if (window.innerWidth >= 1024) {
                setItemsPerPage(3); // lg
            } else if (window.innerWidth >= 768) {
                setItemsPerPage(2); // md
            } else {
                setItemsPerPage(1); // sm
            }
        };

        updateItemsPerPage(); // Initial calculation
        window.addEventListener('resize', updateItemsPerPage);

        return () => window.removeEventListener('resize', updateItemsPerPage);
    }, []);

    useEffect(() => {
        async function isAdmin() {
            const { data: { user }, error } = await supabase.auth.getUser();
            if (error || !user) {
                setIsAdmin(false);
            }
            else {
                setIsAdmin(true);
            }
        }

        isAdmin();
    }, []);

    const handleEdit = (id: number) => {
        const video = videoItems.find((item) => item.id === id);
        if (video) setEditingVideo(video);
    }

    const handleRemove = async (id: number) => {
        if (!window.confirm('Remove this video?')) return;

        const { error } = await supabase.from('videos').delete().eq('id', id);
        if (error) {
            toast.error(`Unable to remove video: ${error.message}`);
            return;
        } else {
            toast.success('Video Deleted Successfully');
        }

        setVideoItems((currentVideos) => currentVideos.filter((video) => video.id !== id));
        setCurrentIndex((currentIndex) => Math.min(currentIndex, Math.max(0, videoItems.length - 2)));

    }

    const handleSave = async (updatedVideo: EditableVideo) => {
        const { error } = await supabase
            .from('videos')
            .update({
                url: updatedVideo.url,
                ratio: updatedVideo.ratio,
            })
            .eq('id', updatedVideo.id);

        if (error) throw new Error(error.message);

        setVideoItems((currentVideos) => currentVideos        .map((video) => video.id === updatedVideo.id ? { ...video, ...updatedVideo } : video));
        setEditingVideo(null);
    }

    const totalItems = videoItems.length;
    // Calculate max index to prevent exposing empty space at the end of the track
    const maxIndex = Math.max(0, totalItems - itemsPerPage);

    // Navigation Logic
    const nextSlide = () => {
        setCurrentIndex((prevIndex) => (prevIndex >= maxIndex ? 0 : prevIndex + 1));
    };

    const prevSlide = () => {
        setCurrentIndex((prevIndex) => (prevIndex <= 0 ? maxIndex : prevIndex - 1));
    };

    // Calculate how far to push the track based on current index and screen size
    const shiftPercentage = (currentIndex * 100) / itemsPerPage;

    return (
        // Outer flex container aligns buttons and the track side-by-side
        <div className="flex items-center justify-between w-full mx-auto gap-4 px-4">
            <Toaster />
            {/* Previous Button - Placed entirely outside the iframe container */}
            <button
                onClick={prevSlide}
                className="shrink-0 bg-gray-200 hover:bg-gray-300 text-gray-800 p-3 rounded-full shadow-md transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500"
                aria-label="Previous Video"
            >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor" className="w-6 h-6">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
                </svg>
            </button>

            {/* Carousel Track Wrapper */}
            <div className="overflow-hidden w-full rounded-xl">
                <div
                    className="flex transition-transform duration-500 ease-in-out"
                    style={{ transform: `translateX(-${shiftPercentage}%)` }}
                >
                    {videoItems.map((video) => (
                        <div
                            key={video.id}
                            onDragOver={(event) => handleDragOver(event, video.id)}
                            onDragLeave={() => setDropTargetId(null)}
                            onDrop={(event) => handleDrop(event, video.id)}
                            onDragEnd={() => {
                                setIsDragging(false);
                                setDropTargetId(null);
                            }}
                            className={`w-full my-auto md:w-1/2 lg:w-1/3 shrink-0 p-2 ${dropTargetId === video.id ? 'ring-4 ring-logo rounded-xl' : ''}`}
                        >
                            {/* Aspect-video maintains 16:9 ratio for iframes */}
                            <div
                                style={{ aspectRatio: video.ratio }}
                                className="group relative w-full bg-gray-100 rounded-lg overflow-hidden shadow-sm border border-gray-200"
                            >
                                <iframe
                                    src={video.url}
                                    title={`${video.id}`}
                                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                                    allowFullScreen
                                    className={`absolute top-0 left-0 w-full h-full border-none ${isDragging ? 'pointer-events-none' : ''}`}
                                ></iframe>
                                {isAdmin && isDragging && (
                                    <div
                                        onDragOver={(event) => handleDragOver(event, video.id)}
                                        onDragLeave={() => setDropTargetId(null)}
                                        onDrop={(event) => handleDrop(event, video.id)}
                                        className={`absolute inset-0 z-20 ${dropTargetId === video.id ? 'bg-logo/20' : 'bg-transparent'}`}
                                    />
                                )}
                                {isAdmin &&
                                    <div className="absolute inset-0 bg-black/20 group-hover:bg-black group-active:bg-black/60 group-focus:bg-black/60 transition-colors duration-500 z-10 invisible cursor-pointer group-hover:visible flex flex-col justify-center items-center gap-4 md:gap-6 xl:gap-8 text-xl lg:text-2xl
                                text-white">
                                        <button
                                            type="button"
                                            draggable={!isReordering}
                                            onDragStart={(event) => handleDragStart(event, video.id)}
                                            aria-label="Drag to reorder video"
                                            title="Drag to reorder"
                                            className="rounded-xl border border-white px-4 py-2 flex items-center gap-3 cursor-grab active:cursor-grabbing hover:text-white hover:bg-logo"
                                        >
                                            Reorder <GripVertical />
                                        </button>
                                        <button type="button" onClick={() => handleEdit(video.id)} className='rounded-xl border border-white hover:bg-white hover:text-black cursor-pointer transition-colors duration-300 px-4 py-2 flex items-center gap-3'>Edit <SquarePen /></button>
                                        <button type="button"
                                            onClick={() => handleRemove(video.id)}
                                            className='rounded-xl border border-white hover:bg-logo hover:text-white cursor-pointer transition-colors duration-300 px-4 py-2 flex items-center gap-3'>Remove <Trash /></button>
                                    </div>
                                }
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            {/* Next Button - Placed entirely outside the iframe container */}
            <button
                onClick={nextSlide}
                className="shrink-0 bg-gray-200 hover:bg-gray-300 text-gray-800 p-3 rounded-full shadow-md transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500"
                aria-label="Next Video"
            >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor" className="w-6 h-6">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                </svg>
            </button>

            {editingVideo && <EditModal video={editingVideo} onClose={() => setEditingVideo(null)} onSave={handleSave} />}
        </div>
    );
}