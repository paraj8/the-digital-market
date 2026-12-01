import { useState } from "react";

import { getCustomerInitials } from "../customerUtils";

interface CustomerAvatarProps {
  fullName: string;
  profileImage: string;
  size?: "medium" | "large";
}

function CustomerAvatar({
  fullName,
  profileImage,
  size = "medium",
}: CustomerAvatarProps) {
  const [imageUnavailable, setImageUnavailable] = useState(false);
  const sizeClass = size === "large" ? "h-16 w-16 text-lg" : "h-11 w-11 text-sm";

  if (profileImage && !imageUnavailable) {
    return (
      <img
        src={profileImage}
        alt=""
        onError={() => setImageUnavailable(true)}
        className={`${sizeClass} shrink-0 rounded-full border border-white/10 object-cover`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`flex ${sizeClass} shrink-0 items-center justify-center rounded-full bg-violet-500/15 font-semibold text-violet-200`}
    >
      {getCustomerInitials(fullName)}
    </span>
  );
}

export default CustomerAvatar;
