import { api } from '../../sync/api.ts'
import { attempt } from '../../sync/service.ts'

export interface NewPost { id: string; name: string; photo: string; author_score: number | null; author_comment: string | null }
export interface Comment { name: string; score: number; comment: string; me: boolean }
/** votes і average — лише чужі оцінки; author_score автор ставить собі сам, у середню вона не входить */
export interface Post { id: string; name: string; author: string; mine: boolean; votes: number; average: number; author_score: number | null; author_comment: string | null; my_score: number | null; comments: Comment[] }
export type DatedPost = Post & { created_at: string }

export const photoUrl = (id: string) => `/api/dirt/${id}/photo`
export const loadPosts = async () => (await api<{ posts: DatedPost[] }>('GET', '/dirt')).posts
export const addPost = (d: NewPost) => attempt(async () => { await api('POST', '/dirt', d) })
export const ratePost = (id: string, score: number, comment: string) => attempt(async () => { await api('PUT', `/dirt/${id}/score`, { score, comment }) })
export const removePost = (id: string) => attempt(async () => { await api('DELETE', `/dirt/${id}`) })
