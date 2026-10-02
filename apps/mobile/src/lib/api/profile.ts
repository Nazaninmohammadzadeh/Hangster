import type { Avatar, Me } from './auth';
import { apiRequest } from './client';

export type ProfileUpdate = { display_name?: string; avatar?: string };

export const profileApi = {
  async getMe(signal?: AbortSignal): Promise<Me> {
    const { data } = await apiRequest<Me>('/api/profiles/me/', { auth: true, signal });
    return data;
  },

  async updateMe(update: ProfileUpdate): Promise<Me> {
    const { data } = await apiRequest<Me>('/api/profiles/me/', {
      method: 'PATCH',
      json: update,
      auth: true,
    });
    return data;
  },

  async listAvatars(signal?: AbortSignal): Promise<Avatar[]> {
    const { data } = await apiRequest<Avatar[]>('/api/profiles/avatars/', { signal });
    return data;
  },
};
