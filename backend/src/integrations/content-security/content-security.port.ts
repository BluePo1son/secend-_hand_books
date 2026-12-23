export const CONTENT_SECURITY_PROVIDER = Symbol('CONTENT_SECURITY_PROVIDER');

export interface ContentSecurityCheck {
  scene:
    | 'listing_title'
    | 'listing_author'
    | 'listing_note'
    | 'verification_statement'
    | 'message'
    | 'reservation_note'
    | 'reservation_reason'
    | 'report_detail'
    | 'appeal_statement'
    | 'listing_restore'
    | 'other';
  openid: string;
  text: string;
}

export interface ContentSecurityProvider {
  checkText(input: ContentSecurityCheck): Promise<void | { flagged?: boolean }>;
}
