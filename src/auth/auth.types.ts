export interface User {
  id: string;
  email: string;
  displayName: string;
  createdAt: Date;
}

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: User;
  }
}
