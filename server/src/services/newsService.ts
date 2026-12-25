import type { News } from '@prisma/client';
import type { NewsDTO } from '@wtr-tourney/shared';
import { prisma } from '../db.js';
import { AppError } from './errors.js';

function toNewsDTO(n: News): NewsDTO {
  return {
    id: n.id,
    title: n.title,
    content: n.content,
    authorName: n.authorName,
    createdAt: n.createdAt.toISOString(),
  };
}

function asText(value: unknown, field: string, maxLength: number): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > maxLength) {
    throw new AppError(
      'INVALID_PAYLOAD',
      `Le champ « ${field} » doit contenir entre 1 et ${maxLength} caractères.`
    );
  }
  return text;
}

export async function createNews(input: unknown, authorName: string): Promise<NewsDTO> {
  const { title, content } = (input ?? {}) as Record<string, unknown>;
  const news = await prisma.news.create({
    data: {
      title: asText(title, 'titre', 120),
      content: asText(content, 'contenu', 1000),
      authorName,
    },
  });
  return toNewsDTO(news);
}

export async function listLatestNews(): Promise<NewsDTO[]> {
  const news = await prisma.news.findMany({ orderBy: { id: 'desc' }, take: 20 });
  return news.map(toNewsDTO);
}
