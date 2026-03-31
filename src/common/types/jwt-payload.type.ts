import { Role } from '../constants/roles.enum';

export type JwtPayload = {
  sub: string;
  email: string;
  role: Role;
  tokenType: 'access' | 'refresh' | 'admin_access';
};
