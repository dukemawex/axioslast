import express, { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import morgan from 'morgan';
import { env } from './config/env';
import { errorMiddleware } from './middleware/error.middleware';
import apiRoutes from './routes/index';
import fundingRoutes from './routes/funding';
import transfersRoutes from './routes/transfers.routes';
import { flutterwaveWebhook } from './controllers/webhook.controller';

const app = express();
app.set('trust proxy', 1);

const normalizeOrigin = (value: string): string | null => {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
};

const defaultClientOrigin = 'https://axioslast-web.vercel.app';
const configuredClientOrigin = process.env.CLIENT_URL ?? env.CLIENT_URL ?? defaultClientOrigin;
const clientOrigin = normalizeOrigin(configuredClientOrigin) || defaultClientOrigin;
const productionClientOrigin = 'https://axioslast-web.vercel.app';

const extraAllowedOrigins = (process.env.CORS_ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((origin) => normalizeOrigin(origin.trim()))
  .filter((origin): origin is string => Boolean(origin));

const allowedOrigins = new Set(
  [
    productionClientOrigin,
    clientOrigin,
    env.FRONTEND_URL,
    'http://localhost:3000',
    'http://localhost:3001',
    'http://localhost:8080',
    'http://localhost:5173',
    ...extraAllowedOrigins,
  ]
);

const vercelPreviewOriginPattern = /^https:\/\/axioslast-web-[a-z0-9-]+\.vercel\.app$/i;

const corsOptions: cors.CorsOptions = {
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-pin-token', 'X-Idempotency-Key', 'X-Requested-With', 'Accept', 'Origin'],
  exposedHeaders: ['Content-Type'],
  maxAge: 86400,
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.has(origin) || vercelPreviewOriginPattern.test(origin)) {
      callback(null, true);
      return;
    }
    console.warn('Blocked CORS origin', { origin });
    callback(new Error('CORS origin blocked'));
  },
};

const normalizeRoutePath = (path: string): string => {
  const normalized = path.replace(/\/+/g, '/');
  return normalized.startsWith('/') ? normalized : `/${normalized}`;
};

const getMountPathFromRegExp = (regexp: RegExp): string => {
  // Matches Express mount regex strings like /^\/api\/v1\/?(?=\/|$)/i and returns "/api/v1".
  const match = regexp.toString().match(/^\/\^\\\/(.+?)\\\/\?\(\?=\\\/\|\$\)\/i$/);
  if (!match) {
    return '';
  }
  return `/${match[1].replace(/\\\//g, '/')}`;
};

type RouteLayer = {
  route?: {
    path: string | string[];
    methods: Record<string, boolean>;
  };
  name?: string;
  regexp?: RegExp;
  handle?: {
    stack?: RouteLayer[];
  };
};

const collectRoutes = (stack: RouteLayer[], prefix = ''): string[] => {
  const routes: string[] = [];

  stack.forEach((layer) => {
    if (layer.route) {
      const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      const methods = Object.entries(layer.route.methods)
        .filter(([, enabled]) => enabled)
        .map(([method]) => method.toUpperCase());

      methods.forEach((method) => {
        paths.forEach((path) => {
          routes.push(`${method} ${normalizeRoutePath(`${prefix}${path}`)}`);
        });
      });
      return;
    }

    if (layer.name === 'router' && layer.handle?.stack) {
      const mountPath = layer.regexp ? getMountPathFromRegExp(layer.regexp) : '';
      routes.push(...collectRoutes(layer.handle.stack, `${prefix}${mountPath}`));
    }
  });

  return routes;
};

const logRouteTree = (): void => {
  const appStack = (app as { _router?: { stack?: RouteLayer[] } })._router?.stack;
  if (!appStack) {
    return;
  }

  const routes = collectRoutes(appStack).sort((a, b) => a.localeCompare(b));
  console.log('📚 Registered routes:\n' + routes.join('\n'));
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(compression());
app.use(morgan('combined'));

// Webhook route needs raw body for HMAC verification
app.use('/api/v1/webhooks', express.raw({ type: 'application/json' }), (req: Request & { rawBody?: Buffer }, _res: Response, next: NextFunction) => {
  req.rawBody = req.body as Buffer;
  next();
});

app.post('/webhooks/flutterwave', express.raw({ type: 'application/json' }), flutterwaveWebhook);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get('/health', (_req: Request, res: Response) => {
  res.json({ service: 'Axios Pay API', status: 'healthy', timestamp: new Date().toISOString() });
});

app.get('/', (_req: Request, res: Response) => {
  res.json({ service: 'Axios Pay API', status: 'running', endpoints: ['/health', '/api/v1/*'] });
});

app.get('/debug/outbound-ip', async (_req: Request, res: Response) => {
  try {
    const axios = require('axios');
    const { data } = await axios.get('https://api.ipify.org?format=json');
    res.json({ outbound_ip: data.ip, timestamp: new Date().toISOString() });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    res.status(500).json({ error: message });
  }
});

app.use('/api/v1', apiRoutes);
app.use('/api/funding', fundingRoutes);
app.use('/api/transfers', transfersRoutes);
logRouteTree();

app.use((_req: Request, res: Response) => {
  res.status(404).json({ error: 'NOT_FOUND', message: 'The requested resource was not found' });
});

app.use(errorMiddleware);

export default app;
