import type { CommentPage, LikeState, Post, PostComment, PostPage } from "@revo/contracts";
import { CLIENT_HEADER, CLIENT_HEADER_VALUE, type ApiProblem } from "@revo/contracts";
import {
  type InfiniteData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ApiRequestError, api } from "./client";

const FEED_KEY = ["posts", "feed"] as const;
const postKey = (id: string) => ["posts", "post", id] as const;
const commentsKey = (id: string) => ["posts", "comments", id] as const;

export function useFeed(scope: "everyone" | "following" = "everyone") {
  return useInfiniteQuery({
    queryKey: [...FEED_KEY, scope],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      api<PostPage>(
        "GET",
        `/posts/feed?scope=${scope}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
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
        `/posts/people/${accountId}${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ""}`,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}

export function usePost(id: string) {
  return useQuery({ queryKey: postKey(id), queryFn: () => api<Post>("GET", `/posts/${id}`) });
}

/** Words, photos and an optional car go up together as one form. */
export function useCreatePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { body: string; carId: string; photos: Blob[] }) => {
      const form = new FormData();
      if (input.body.trim()) form.set("body", input.body.trim());
      if (input.carId) form.set("carId", input.carId);
      input.photos.forEach((photo, i) => form.append("photos", photo, `photo-${i}.webp`));
      let response: Response;
      try {
        response = await fetch("/api/v1/posts", {
          method: "POST",
          credentials: "same-origin",
          headers: { [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
          body: form,
        });
      } catch {
        throw new ApiRequestError({
          type: "about:blank",
          title: "No connection",
          status: 0,
          code: "internal",
        });
      }
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new ApiRequestError(data as ApiProblem);
      return data as Post;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["posts"] }),
  });
}

export function useDeletePost(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>("DELETE", `/posts/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["posts"] }),
  });
}

/** Changes one post wherever it is cached: the feed, a person's posts and the post page. */
function patchPost(queryClient: ReturnType<typeof useQueryClient>, id: string, change: (post: Post) => Post) {
  queryClient.setQueriesData<InfiniteData<PostPage>>({ queryKey: ["posts"] }, (data) => {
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
    },
    onSuccess: (state, post) => patchPost(queryClient, post.id, (current) => ({ ...current, ...state })),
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

export function useAddComment(postId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { body: string; parentId?: string; mentions?: string[] }) =>
      api<PostComment>("POST", `/posts/${postId}/comments`, input),
    onSuccess: () => {
      patchPost(queryClient, postId, (post) => ({ ...post, commentCount: post.commentCount + 1 }));
      return queryClient.invalidateQueries({ queryKey: commentsKey(postId) });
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
    onSuccess: () => queryClient.invalidateQueries({ queryKey: commentsKey(postId) }),
  });
}

export function usePinComment(postId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (commentId: string | null) => api<void>("PUT", `/posts/${postId}/pin`, { commentId }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: commentsKey(postId) }),
  });
}
