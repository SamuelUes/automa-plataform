import Image from "next/image";

type AuthBrandPanelProps = {
  image: string;
  imageAlt: string;
  headline: string;
  description: string;
};

export function AuthBrandPanel({
  image,
  imageAlt,
  headline,
  description,
}: AuthBrandPanelProps) {
  return (
    <aside className="relative flex h-16 w-full shrink-0 overflow-hidden bg-[#242424] text-white lg:min-h-dvh lg:w-[42%] lg:flex-col lg:justify-between">
      <Image
        src={image}
        alt={imageAlt}
        fill
        loading="eager"
        sizes="(min-width: 1280px) 42vw, 42vw"
        className="object-cover"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-linear-to-b from-[#242424]/25 via-[#242424]/35 to-[#242424]/95"
      />
      <div className="relative z-10 hidden items-center gap-3 p-10 pb-0 lg:flex">
        <Image src="/manisa-logo.png" alt="MANISA" width={76} height={88} className="h-12 w-auto object-contain" />
        <span className="text-sm font-semibold tracking-tight">PulsoAI</span>
      </div>
      <div className="relative z-10 hidden max-w-xl p-10 pt-0 xl:p-14 lg:block">
        <div aria-hidden="true" className="mb-5 h-1 w-10 rounded-full bg-primary" />
        <h2 className="max-w-[14ch] text-4xl font-semibold leading-tight tracking-tight text-white">
          {headline}
        </h2>
        <p className="mt-4 max-w-sm text-sm leading-relaxed text-white/75">
          {description}
        </p>
      </div>
    </aside>
  );
}
