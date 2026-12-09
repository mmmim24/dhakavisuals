'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { embedToUrl } from '@/lib/regex';
import { useRouter } from 'next/navigation'

export default function VideoUploadForm({ onSuccess }: { onSuccess?: () => void }) {
    const supabase = createClient()

    const [videoUrl, setVideoUrl] = useState('')
    const [ratio, setRatio] = useState('')
    const [uploading, setUploading] = useState(false)
    const [error, setError] = useState('')

    const router = useRouter();

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault()
        setError('')

        if (!ratio) {
            setError('Please select a ratio');
            return;
        }

        setUploading(true)

        try {
            const { data: insertedVideo, error: insertError } = await supabase
                .from('videos')
                .insert({
                    url: embedToUrl(videoUrl),
                    ratio: ratio,
                    sort_order: 0,
                })
                .select('id')
                .single()

            if (insertError) {
                setError(insertError.message)
                return
            }

            const { error: sortOrderError } = await supabase
                .from('videos')
                .update({ sort_order: insertedVideo.id })
                .eq('id', insertedVideo.id)
                .select('id')
                .single()

            if (sortOrderError) {
                setError(`Video was added, but its sort order could not be initialized: ${sortOrderError.message}`)
                return
            }

            setVideoUrl('')
            setRatio('')
            onSuccess?.()
            router.push('/videography')
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Something went wrong, please try again')
        } finally {
            setUploading(false)
        }
    }

    return (
        <>
            <div className='max-w-7xl mx-auto my-20'>

                <form onSubmit={handleSubmit} className="w-full space-y-3 rounded-lg border p-4">

                    <input
                        type="text"
                        placeholder="YouTube or Facebook video link"
                        value={videoUrl}
                        onChange={(e) => setVideoUrl(e.target.value)}
                        className="w-full rounded-md border px-3 py-2"
                        required
                    />

                    <div className="flex justify-between items-end">
                        <div>
                            <label className="mb-1 block text-sm text-neutral-500">
                                Aspect Ratio
                            </label>
                            <select onChange={(e) => setRatio(e.target.value)} className='border p-2 rounded-md' required>
                                <option value={ratio}>Select</option>
                                <option value="16/9">landscape (16:9)</option>
                                <option value="1/1">square (1:1)</option>
                                <option value="9/16">reel (9:16)</option>
                            </select>
                        </div>
                        <button
                            type="submit"
                            disabled={uploading}
                            className="rounded-md bg-logo uppercase px-4 py-2 text-white disabled:opacity-50"
                        >
                            {uploading ? 'Uploading...' : 'Add Video'}
                        </button>

                        {error && <p className="text-sm text-red-500">{error}</p>}
                    </div>

                </form>

            </div>
        </>
    )
}