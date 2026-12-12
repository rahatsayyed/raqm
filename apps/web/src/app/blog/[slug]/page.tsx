import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { JsonLd } from '@/components/content/JsonLd';
import { PostBody } from '@/components/content/PostBody';
import { PostCover } from '@/components/content/PostCover';
import { PromoCard } from '@/components/content/PromoCard';
import { Toc } from '@/components/content/ArticleRail';
import { ShareRow } from '@/components/content/ShareRow';
import { FaqAccordion } from '@/components/sections/FaqAccordion';
import { Rise } from '@/components/content/Rise';
import { PostCard } from '@/components/content/PostIndex';
import { formatDate, getPost, getToc, POSTS, readMinutes, sortedPosts } from '@/content/posts';
import { AUTHOR, absoluteUrl } from '@/content/site';
import { pageMeta } from '@/lib/seo/meta';
import { blogPostingNode, breadcrumbNode, graph, siteNodes, webPageNode } from '@/lib/seo/schema';

export const dynamicParams = false;

export function generateStaticParams() {
  return POSTS.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const post = getPost(slug);
  if (!post) return {};
  return pageMeta(`/blog/${post.slug}`, post.title, post.description, {
    publishedTime: post.publishedAt,
    modifiedTime: post.updatedAt,
    authors: [AUTHOR.name],
    tags: [post.tag],
  });
}

const MONO = 'font-[family-name:var(--font-fira-mono)]';
const LABEL = `flex items-center gap-2.5 ${MONO} text-[12px] uppercase tracking-[0.14em] text-ink-subtle`;
const SPLIT = 'grid gap-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16';
const H2 = 'text-[clamp(1.75rem,3.4vw,2.75rem)] font-light leading-[1.05] tracking-[0] text-ink';

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = getPost(slug);
  if (!post) notFound();

  const path = `/blog/${post.slug}`;
  const url = absoluteUrl(path);
  const toc = getToc(post);
  const more = sortedPosts()
    .filter((p) => p.slug !== post.slug)
    .sort((a, b) => Number(b.tag === post.tag) - Number(a.tag === post.tag))
    .slice(0, 3)
    .map((p) => ({ ...p, date: formatDate(p.publishedAt), minutes: readMinutes(p) }));

  return (
    <main id="main-content" className="pb-28 lg:pb-48">
      <JsonLd
        data={graph(
          ...siteNodes(),
          webPageNode('WebPage', path, post.title, post.description, { mainEntity: { '@id': `${url}#article` } }),
          blogPostingNode(post),
          breadcrumbNode(path, [
            { name: 'Blog', path: '/blog' },
            { name: post.title, path },
          ]),
          {
            '@type': 'FAQPage',
            '@id': `${url}#faq`,
            mainEntity: post.faq.map((f) => ({
              '@type': 'Question',
              name: f.q,
              acceptedAnswer: { '@type': 'Answer', text: f.a },
            })),
          },
        )}
      />

      <Rise as="header" className="mx-auto w-full max-w-[var(--site-w)] px-4 pb-10 pt-32 md:px-6 lg:pb-12 lg:pt-40">
        <nav aria-label="Breadcrumb" className={LABEL}>
          <span className="size-1.5 rounded-[1px] bg-accent" aria-hidden="true" />
          <Link href="/blog" className="underline-offset-4 hover:underline">Blog</Link>
          <span aria-hidden="true">/</span>
          <Link
            href={`/blog#tag=${post.tag.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
            rel="nofollow"
            className="underline-offset-4 hover:underline"
          >
            {post.tag}
          </Link>
        </nav>
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)] lg:items-end lg:gap-16">
          <h1 className="text-balance text-[clamp(2.25rem,min(4.6vw,9dvh),4.25rem)] font-light leading-[1.02] tracking-[0] text-ink">
            {post.title}
          </h1>
          <p className="max-w-[34rem] text-[16px] leading-[1.45] text-ink-muted sm:text-lead lg:justify-self-end">{post.description}</p>
        </div>
        <div className="mt-10 flex flex-col gap-5 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className={`${MONO} text-[12px] uppercase leading-5 tracking-[0.1em] text-ink-subtle`}>
            <span className="text-ink">{AUTHOR.name}</span>
            {' · '}
            <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
            {post.updatedAt !== post.publishedAt && (
              <>
                {' · Updated '}
                <time dateTime={post.updatedAt}>{formatDate(post.updatedAt)}</time>
              </>
            )}
            {` · ${readMinutes(post)} min read`}
          </p>
          <ShareRow url={url} title={post.title} />
        </div>
      </Rise>

      <div className="mx-auto w-full max-w-[var(--site-w)] px-4 md:px-6">
        <PostCover variant={post.cover} fit className="aspect-[16/9] rounded-[12px] border border-line md:aspect-[3/1]" />

        <div className={`${SPLIT} mt-12 lg:mt-16`}>
          <aside className="hidden lg:block" aria-label="Table of contents">
            <div className="sticky top-[104px] flex max-w-[20rem] flex-col gap-10">
              <div>
                <p className={`${LABEL} mb-4`}>In this post</p>
                <Toc items={toc} />
              </div>
              <PromoCard />
            </div>
          </aside>

          <article className="min-w-0 max-w-[720px]">
            <aside className="border-y border-line py-7">
              <p className={LABEL}>
                <span className="size-1.5 rounded-[1px] bg-accent" aria-hidden="true" />
                Quick answer
              </p>
              <p className="mt-4 text-[16px] leading-[1.55] text-ink sm:text-[clamp(1.25rem,1.9vw,1.625rem)] sm:font-light sm:leading-[1.4]">{post.quickAnswer}</p>
            </aside>

            {toc.length > 0 && (
              <div className="border-b border-line py-6 lg:hidden">
                <p className={`${LABEL} mb-4`}>In this post</p>
                <Toc items={toc} collapsible />
              </div>
            )}

            <div className="mt-8 [&>div>h2:first-child]:mt-0">
              <PostBody blocks={post.body} />
            </div>
          </article>
        </div>

        <section aria-labelledby="faq-h" className={`${SPLIT} mt-12 border-t border-line py-12 lg:mt-20 lg:py-16`}>
          <h2 id="faq-h" className={H2}>Common questions</h2>
          <FaqAccordion variant="light" categories={[{ id: 'post', label: 'Post', items: post.faq }]} compact />
        </section>

        <section aria-labelledby="author-h" className={`${SPLIT} border-t border-line py-12 lg:py-16`}>
          <h2 id="author-h" className={H2}>Written by</h2>
          <div className="flex items-start gap-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-[4px] bg-brand font-medium text-brand-ink" aria-hidden="true">
              {AUTHOR.name[0]}
            </span>
            <div>
              <p className="text-[20px] leading-6 text-ink">{AUTHOR.name}</p>
              <p className={`${MONO} mt-1.5 text-[12px] uppercase tracking-[0.1em] text-ink-subtle`}>{AUTHOR.role}</p>
              <p className="mt-3 max-w-[34rem] text-[16px] leading-6 text-ink-muted">{AUTHOR.bio}</p>
            </div>
          </div>
        </section>

        {more.length > 0 && (
          <section className="border-t border-line pt-12 lg:pt-16" aria-labelledby="more-h">
            <div className="mb-8 flex items-end justify-between gap-6">
              <h2 id="more-h" className={H2}>Keep reading</h2>
              <Link href="/blog" className={`${MONO} shrink-0 text-[12px] uppercase tracking-[0.1em] text-ink underline decoration-line underline-offset-4 hover:decoration-ink`}>
                All posts
              </Link>
            </div>
            <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {more.map((p) => (
                <PostCard key={p.slug} p={p} as="h3" />
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  );
}
