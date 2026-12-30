import type { CommentPage, LikeState, Post, PostComment, PostPage, TrendingTag } from "@revo/contracts";
import { IDEMPOTENCY_HEADER } from "@revo/contracts";
import {
  type InfiniteData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { api, upload } from "./client";
import { forgetPhotos } from "./photo-cache";

const FEED_KEY = ["posts", "feed"] as const;

/** A small first group so the first screen shows fast, then bigger groups while scrolling. */
const FIRST_PAGE = 6;
const NEXT_PAGE = 10;
const pageLimit = (cursor: string) => `limit=${cursor ? NEXT_PAGE : FIRST_PAGE}`;
const postKey = (id: string) => ["posts", "post", id] as const;
const commentsKey = (id: string) => ["posts", "comments", id] as const;

export function useFeed(scope: "foryou" | "everyone" | "following" = "foryou") {
  return useInfiniteQuery({
    queryKey: [...FEED_KEY, scope],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      api<PostPage>(
        "GET",
        `/posts/feed?scope=${scope}&${pageLimit(pageParam)}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}

export function usePeoplePosts(accountId: string) {
  return useInfiniteQuery({
    queryKey: ["posts", "person", accountId],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      api<PostPage>(
        "GET",
        `/posts/people/${accountId}?${pageLimit(pageParam)}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}

export function usePost(id: string) {
  return useQuery({ queryKey: postKey(id), queryFn: () => api<Post>("GET", `/posts/${id}`) });
}

/**
 * Changes the words of my post (PATCH /posts/:id, ADR 0080). The server checks it is mine and
 * screens the new words like a new post; its answer replaces the post everywhere it is shown.
 */
export function useEditPost(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => api<Post>("PATCH", `/posts/${id}`, { body }),
    onSuccess: (post) => patchPost(queryClient, id, () => post),
  });
}

/** Words, photos and an optional car go up together as one form. */
export function useCreatePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      body: string;
      carId: string;
      photos: Blob[];
      groupId?: string;
      question?: boolean;
      topic?: string;
      /** One per form: a second tap or a retry returns the same post (ADR 0078). */
      idempotencyKey?: string;
    }) => {
      const form = new FormData();
      if (input.body.trim()) form.set("body", input.body.trim());
      if (input.carId) form.set("carId", input.carId);
      if (input.groupId) form.set("groupId", input.groupId);
      if (input.question) form.set("question", "1");
      if (input.question && input.topic?.trim()) form.set("topic", input.topic.trim());
      input.photos.forEach((photo, i) => form.append("photos", photo, `photo-${i}.webp`));
      return upload<Post>(
        "POST",
        "/posts",
        form,
        undefined,
        input.idempotencyKey ? { [IDEMPOTENCY_HEADER]: input.idempotencyKey } : {},
      );
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["posts"] }),
  });
}

/** Every cached list of posts: feeds, profiles, tags (under "posts") and group posts. */
const POST_LISTS = [["posts"], ["groups", "posts"]] as const;

export function useDeletePost(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>("DELETE", `/posts/${id}`),
    onSuccess: () => {
      // Gone at once from every list and from the saved photos, then the lists refresh.
      forgetPhotos(removePosts(queryClient, (post) => post.id === id));
      return Promise.all(POST_LISTS.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    },
  });
}

/** Changes one post wherever it is cached: the feed, a person's posts and the post page. */
/** Changes one post wherever it is shown, so a like shows at once in every list. */
export function patchPost(queryClient: QueryClient, id: string, change: (post: Post) => Post) {
  for (const queryKey of POST_LISTS)
    queryClient.setQueriesData<InfiniteData<PostPage>>({ queryKey }, (data) => {
      if (!data || !("pages" in data) || !Array.isArray(data.pages) || !data.pages[0]?.items) return data;
      return {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: page.items.map((post) => (post.id === id ? change(post) : post)),
        })),
      };
    });
  queryClient.setQueryData<Post>(postKey(id), (post) => (post ? change(post) : post));
}

/**
 * Takes posts out of every cached list and drops their own pages (deleted, taken down, or by
 * someone just blocked). Returns the photo links of what was removed, so the saved photos can
 * be dropped too (ADR 0069).
 */
export function removePosts(queryClient: QueryClient, match: (post: Post) => boolean): string[] {
  const photos: string[] = [];
  const gone = (post: Post) => {
    if (!match(post)) return false;
    photos.push(...post.photoUrls);
    return true;
  };
  for (const queryKey of POST_LISTS)
    queryClient.setQueriesData<InfiniteData<PostPage>>({ queryKey }, (data) => {
      if (!data || !("pages" in data) || !Array.isArray(data.pages) || !data.pages[0]?.items) return data;
      if (!data.pages.some((page) => page.items.some(match))) return data;
      return {
        ...data,
        pages: data.pages.map((page) => ({ ...page, items: page.items.filter((p) => !gone(p)) })),
      };
    });
  for (const query of queryClient.getQueryCache().findAll({ queryKey: ["posts", "post"] })) {
    const post = query.state.data as Post | undefined;
    // A page that is open keeps showing until it is left (it would only ask again and fail).
    if (post && gone(post) && query.getObserversCount() === 0)
      queryClient.removeQueries({ queryKey: query.queryKey, exact: true });
  }
  return [...new Set(photos)];
}

/**
 * The newest tap per post or comment. With quick taps (like, unlike, like) an older answer can
 * arrive last; only the newest tap's answer is shown, so the heart doesn't flicker.
 */
const latestTap = new Map<string, number>();
let taps = 0;
const tap = (id: string) => {
  const n = ++taps;
  latestTap.set(id, n);
  return n;
};
const isLatest = (id: string, n: number | undefined) => latestTap.get(id) === n;

/** Like or unlike, shown straight away and put right if the server disagrees. */
export function useToggleLike() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (post: Pick<Post, "id" | "likedByMe">) =>
      api<LikeState>(post.likedByMe ? "DELETE" : "PUT", `/posts/${post.id}/like`),
    onMutate: (post) => {
      patchPost(queryClient, post.id, (current) => ({
        ...current,
        likedByMe: !post.likedByMe,
        likeCount: Math.max(0, current.likeCount + (post.likedByMe ? -1 : 1)),
      }));
      return { tap: tap(post.id) };
    },
    onSuccess: (state, post, context) => {
      if (isLatest(post.id, context?.tap))
        patchPost(queryClient, post.id, (current) => ({ ...current, ...state }));
    },
    onError: (_error, post) =>
      patchPost(queryClient, post.id, (current) => ({
        ...current,
        likedByMe: post.likedByMe,
        likeCount: Math.max(0, current.likeCount + (post.likedByMe ? 1 : -1)),
      })),
  });
}

export function useComments(postId: string) {
  return useInfiniteQuery({
    queryKey: commentsKey(postId),
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      api<CommentPage>(
        "GET",
        `/posts/${postId}/comments${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ""}`,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}

type CommentPages = InfiniteData<CommentPage>;

/** Changes one comment (top level or reply) in the cached comment pages of a post. */
function patchComment(
  queryClient: ReturnType<typeof useQueryClient>,
  postId: string,
  id: string,
  change: (comment: PostComment) => PostComment,
) {
  const visit = (comment: PostComment): PostComment => {
    const updated = comment.id === id ? change(comment) : comment;
    return updated.replies.length ? { ...updated, replies: updated.replies.map(visit) } : updated;
  };
  queryClient.setQueryData<CommentPages>(commentsKey(postId), (data) =>
    data ? { ...data, pages: data.pages.map((page) => ({ ...page, items: page.items.map(visit) })) } : data,
  );
}

/**
 * Puts the server's answer for a new comment straight into the list, so it shows without
 * loading all comments again. Returns false when it can't (the list isn't fully loaded yet).
 */
function insertComment(queryClient: ReturnType<typeof useQueryClient>, postId: string, comment: PostComment) {
  let inserted = false;
  queryClient.setQueryData<CommentPages>(commentsKey(postId), (data) => {
    if (!data?.pages.length) return data;
    if (comment.parentId) {
      const pages = data.pages.map((page) => ({
        ...page,
        items: page.items.map((item) => {
          if (item.id !== comment.parentId) return item;
          inserted = true;
          return { ...item, replies: [...item.replies, comment] };
        }),
      }));
      return inserted ? { ...data, pages } : data;
    }
    const last = data.pages[data.pages.length - 1]!;
    if (last.nextCursor) return data;
    inserted = true;
    return { ...data, pages: [...data.pages.slice(0, -1), { ...last, items: [...last.items, comment] }] };
  });
  return inserted;
}

export function useAddComment(postId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { body: string; parentId?: string; mentions?: string[]; gif?: string }) =>
      api<PostComment>("POST", `/posts/${postId}/comments`, input),
    onSuccess: (comment) => {
      patchPost(queryClient, postId, (post) => ({ ...post, commentCount: post.commentCount + 1 }));
      if (!insertComment(queryClient, postId, comment)) {
        return queryClient.invalidateQueries({ queryKey: commentsKey(postId) });
      }
    },
  });
}

export function useDeleteComment(postId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (commentId: string) => api<void>("DELETE", `/posts/${postId}/comments/${commentId}`),
    onSuccess: () => {
      patchPost(queryClient, postId, (post) => ({
        ...post,
        commentCount: Math.max(0, post.commentCount - 1),
      }));
      return queryClient.invalidateQueries({ queryKey: commentsKey(postId) });
    },
  });
}

export function useEditComment(postId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) =>
      api<PostComment>("PATCH", `/posts/${postId}/comments/${id}`, { body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: commentsKey(postId) }),
  });
}

export function useToggleCommentLike(postId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (comment: Pick<PostComment, "id" | "likedByMe">) =>
      api<LikeState>(comment.likedByMe ? "DELETE" : "PUT", `/posts/${postId}/comments/${comment.id}/like`),
    // Shown straight away; the server's count replaces it, and a failure puts it back.
    onMutate: (comment) => {
      patchComment(queryClient, postId, comment.id, (current) => ({
        ...current,
        likedByMe: !comment.likedByMe,
        likeCount: Math.max(0, current.likeCount + (comment.likedByMe ? -1 : 1)),
      }));
      return { tap: tap(comment.id) };
    },
    onSuccess: (state, comment, context) => {
      if (isLatest(comment.id, context?.tap)) {
        patchComment(queryClient, postId, comment.id, (current) => ({ ...current, ...state }));
      }
    },
    onError: (_error, comment) =>
      patchComment(queryClient, postId, comment.id, (current) => ({
        ...current,
        likedByMe: comment.likedByMe,
        likeCount: Math.max(0, current.likeCount + (comment.likedByMe ? 1 : -1)),
      })),
  });
}

export function usePinComment(postId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (commentId: string | null) => api<void>("PUT", `/posts/${postId}/pin`, { commentId }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: commentsKey(postId) }),
  });
}

/** Ask the community (ADR 0033): questions, all or unanswered, optionally for one car make. */
export function useQuestions(filter: "all" | "unanswered", topic: string) {
  return useInfiniteQuery({
    queryKey: ["posts", "questions", filter, topic.toLowerCase()],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      api<PostPage>(
        "GET",
        `/posts/questions?filter=${filter}${topic ? `&topic=${encodeURIComponent(topic)}` : ""}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}

/** The person who asked marks the best answer (or clears it with null). */
export function useMarkAnswer(postId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (commentId: string | null) => api<void>("PUT", `/posts/${postId}/answer`, { commentId }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: commentsKey(postId) }),
        queryClient.invalidateQueries({ queryKey: ["posts"] }),
      ]),
  });
}

/** Trending hashtags (ADR 0038): refreshed every few minutes, shared by every screen. */
export function useTrendingTags() {
  return useQuery({
    queryKey: ["posts", "tags"],
    queryFn: () => api<{ tags: TrendingTag[] }>("GET", "/posts/tags?limit=12"),
    staleTime: 5 * 60_000,
  });
}

/** Public posts with one hashtag, newest first. */
export function useTagPosts(tag: string) {
  return useInfiniteQuery({
    queryKey: ["posts", "tag", tag],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      api<PostPage>(
        "GET",
        `/posts/tags/${encodeURIComponent(tag)}?${pageLimit(pageParam)}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}

/** Save (bookmark) or unsave a post; private. The card shows it at once. */
export function useToggleSave() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (post: Pick<Post, "id" | "savedByMe">) =>
      api<{ savedByMe: boolean }>(post.savedByMe ? "DELETE" : "PUT", `/posts/${post.id}/save`),
    onMutate: (post) =>
      patchPost(queryClient, post.id, (current) => ({ ...current, savedByMe: !post.savedByMe })),
    onError: (_error, post) =>
      patchPost(queryClient, post.id, (current) => ({ ...current, savedByMe: post.savedByMe })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["posts", "saved"] }),
  });
}

/** My saved posts, newest first. */
export function useSavedPosts() {
  return useInfiniteQuery({
    queryKey: ["posts", "saved"],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      api<PostPage>(
        "GET",
        `/posts/saved?${pageLimit(pageParam)}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}
