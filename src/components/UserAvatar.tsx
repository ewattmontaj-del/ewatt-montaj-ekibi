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
  /** true ise yüklenmiş fotoğraf yerine her zaman dairesel monogram rozeti gösterir. */
  forceMonogram?: boolean;
}

/**
 * Kullanıcı avatarı: yüklenmiş fotoğraf varsa gösterir,
 * yoksa (veya eski hazır avatar adresi kayıtlıysa) baş harf dairesine döner.
 * forceMonogram=true olduğunda her zaman monogram rozeti gösterilir.
 */
export const UserAvatar: React.FC<UserAvatarProps> = ({
  avatar,
  name,
  email,
  className = '',
  textClassName = 'text-sm',
  forceMonogram = false,
}) => {
  if (!forceMonogram && isUploadedAvatar(avatar)) {
    return (
      <img
        src={avatar as string}
        alt={name || 'Profil fotoğrafı'}
        className={`${className} rounded-full object-cover`}
      />
    );
  }

  return (
    <div
      className={`${className} ${textClassName} flex items-center justify-center rounded-full bg-[#13233F] text-[#2ED9A0] font-black uppercase select-none`}
      aria-label={name || 'Profil'}
      title={name || undefined}
    >
      {getInitials(name, email)}
    </div>
  );
};
