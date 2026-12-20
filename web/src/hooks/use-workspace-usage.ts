import { useAuth } from '@/hooks/auth-hooks';
import { useFetchUserInfo } from '@/hooks/use-user-setting-request';
import { getUserAiUsage } from '@/services/ai-management-service';
import { useQuery } from '@tanstack/react-query';

export function useWorkspaceUsage() {
  const { isLogin } = useAuth();
  const { data: user } = useFetchUserInfo();
  return useQuery({
    queryKey: ['workspace-ai-usage', user?.id],
    enabled: isLogin === true && Boolean(user?.id),
    queryFn: async () => {
      const data = await getUserAiUsage();
      if (data?.code !== 0 || !data.data) {
        throw new Error('Usage statistics unavailable');
      }
      return data.data;
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
}
