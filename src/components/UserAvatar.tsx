import React from 'react';
import { getInitials, isUploadedAvatar } from '../lib/avatar';

interface UserAvatarProps {
  avatar?: string | null;
  name?: string | null;
  email?: string | null;
  /** Boyut / kenarlık / efekt sınıfları (örn. "w-9 h-9 rounded-full border-2 border-[#2ED9A0]"). */
  className?: string;
  /** Baş harflerin yazı boyutu (örn. "text-xs"). */
  textClassName?: string;
}

/**
 * Kullanıcı avatarı: yüklenmiş fotoğraf varsa gösterir,
 * yoksa (veya eski hazır avatar adresi kayıtlıysa) baş harf dairesine düşer.
 */
export const UserAvatar: React.FC<UserAvatarProps> = ({
  avatar,
  name,
  email,
  className = '',
  textClassName = 'text-sm',
}) => {
  if (isUploadedAvatar(avatar)) {
    return (
      <img
        src={avatar as string}
        alt={name || 'Profil fotoğrafı'}
        className={`${className} object-cover`}
      />
    );
  }

  return (
    <div
      className={`${className} ${textClassName} flex items-center justify-center bg-[#13233F] text-[#2ED9A0] font-black uppercase select-none`}
      aria-label={name || 'Profil'}
      title={name || undefined}
    >
      {getInitials(name, email)}
    </div>
  );
};
