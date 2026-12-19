export type FooterContent = {
  brandDescription: string;
  contactHeading: string;
  address: string;
  phones: string[];
  email: string;
  quickLinksHeading: string;
  /** Footer links may leave the page (/about, /#activities), unlike the header section links. */
  quickLinks: { id: string; label: string; href: string }[];
  copyrightLabel: string;
};
