import { useRef, useState } from 'react';
import {
  ArrowDown, ArrowUp, Trash2, Plus, Heading, AlignLeft, Image, MousePointerClick, Ticket, Quote, Store,
  BarChart3, Minus, FileText,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { EmailBlock, EmailContent, EmailTemplate } from '@/lib/emailMarketingAdmin';
import { BUTTON_TARGETS } from './emailUi';

const BLOCK_TYPES: { type: EmailBlock['type']; label: string; icon: typeof Heading; hint: string }[] = [
  { type: 'heading', label: 'Título', icon: Heading, hint: 'Frase grande no topo' },
  { type: 'text', label: 'Texto', icon: AlignLeft, hint: 'Parágrafos; **negrito** e links funcionam' },
  { type: 'image', label: 'Imagem', icon: Image, hint: 'Endereço https:// da imagem' },
  { type: 'button', label: 'Botão', icon: MousePointerClick, hint: 'Leva para o painel, planos, loja ou link' },
  { type: 'coupon', label: 'Cupom em destaque', icon: Ticket, hint: 'Desconto e prazo da oferta escolhida' },
  { type: 'testimonial', label: 'Depoimento', icon: Quote, hint: 'Frase de um lojista' },
  { type: 'stores', label: 'Lojas de exemplo', icon: Store, hint: 'Até 6 lojas com link' },
  { type: 'summary', label: 'Números do mês', icon: BarChart3, hint: 'Visitas, WhatsApp, pedidos (resumo mensal)' },
  { type: 'divider', label: 'Divisor', icon: Minus, hint: 'Linha separadora' },
];

const LABEL = Object.fromEntries(BLOCK_TYPES.map((b) => [b.type, b])) as Record<EmailBlock['type'], (typeof BLOCK_TYPES)[number]>;

function newBlock(type: EmailBlock['type']): EmailBlock {
  switch (type) {
    case 'heading': return { type, text: '' };
    case 'text': return { type, text: '' };
    case 'image': return { type, url: '', alt: '' };
    case 'button': return { type, label: 'Abrir meu painel', target: 'painel' };
    case 'coupon': return { type, title: 'Seu desconto' };
    case 'testimonial': return { type, quote: '', author: '' };
    case 'stores': return { type, title: 'Veja lojas no ar', items: [{ name: '', url: 'https://vitrineturbo.com/' }] };
    case 'summary': return { type };
    case 'divider': return { type };
  }
}

type Field = HTMLInputElement | HTMLTextAreaElement;

interface Props {
  value: EmailContent;
  onChange: (value: EmailContent) => void;
  variables: { key: string; label: string }[];
  templates?: EmailTemplate[];
  onSaveAsTemplate?: () => void;
  hideSubject?: boolean;
  subjectOnly?: boolean;
}

export default function BlockEditor({ value, onChange, variables, templates, onSaveAsTemplate, hideSubject, subjectOnly }: Props) {
  const lastField = useRef<{ el: Field; apply: (next: string) => void } | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  const setBlocks = (blocks: EmailBlock[]) => onChange({ ...value, blocks });
  const updateBlock = (index: number, patch: Partial<EmailBlock>) =>
    setBlocks(value.blocks.map((b, i) => (i === index ? ({ ...b, ...patch } as EmailBlock) : b)));
  const move = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= value.blocks.length) return;
    const next = [...value.blocks];
    [next[index], next[target]] = [next[target], next[index]];
    setBlocks(next);
  };
  const remove = (index: number) => setBlocks(value.blocks.filter((_, i) => i !== index));
  const add = (type: EmailBlock['type']) => setBlocks([...value.blocks, newBlock(type)]);

  // Guarda o último campo de texto focado, para a variável entrar onde está o cursor.
  const track = (apply: (next: string) => void) => ({
    onFocus: (e: React.FocusEvent<Field>) => {
      lastField.current = { el: e.currentTarget, apply };
    },
  });

  const insertVariable = (key: string) => {
    const token = `{{${key}}}`;
    const target = lastField.current;
    if (!target || !document.body.contains(target.el)) {
      navigator.clipboard?.writeText(token);
      setHint(`Copiado ${token}: clique num campo e cole.`);
      setTimeout(() => setHint(null), 2500);
      return;
    }
    const el = target.el;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    const next = el.value.slice(0, start) + token + el.value.slice(end);
    target.apply(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const loadTemplate = (id: string) => {
    const tpl = templates?.find((t) => t.id === id);
    if (!tpl) return;
    const hasContent = value.blocks.length > 0 || value.subject.trim();
    if (hasContent && !window.confirm(`Trocar o conteúdo atual pelo template "${tpl.name}"?`)) return;
    onChange({ subject: tpl.subject, preheader: tpl.preheader, blocks: tpl.blocks });
  };

  return (
    <div className="space-y-4">
      {(templates?.length || onSaveAsTemplate) && !subjectOnly ? (
        <div className="flex flex-wrap items-center gap-2">
          {templates && templates.length > 0 && (
            <Select value="" onValueChange={loadTemplate}>
              <SelectTrigger className="w-auto min-w-[220px] h-9">
                <FileText className="h-4 w-4 mr-2 text-muted-foreground" />
                <SelectValue placeholder="Começar de um template" />
              </SelectTrigger>
              <SelectContent>
                {templates.map((t) => (
                  <SelectItem key={t.id} value={t.id}>{t.name}{t.language !== 'pt' ? ` (${t.language})` : ''}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {onSaveAsTemplate && (
            <Button type="button" variant="ghost" size="sm" onClick={onSaveAsTemplate}>Salvar como template</Button>
          )}
        </div>
      ) : null}

      {!hideSubject && (
        <div className="grid gap-3">
          <div className="space-y-1.5">
            <Label>Assunto</Label>
            <Input
              value={value.subject}
              onChange={(e) => onChange({ ...value, subject: e.target.value })}
              {...track((next) => onChange({ ...value, subject: next }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Texto de pré-visualização</Label>
            <Input
              value={value.preheader}
              onChange={(e) => onChange({ ...value, preheader: e.target.value })}
              {...track((next) => onChange({ ...value, preheader: next }))}
            />
            <p className="text-xs text-muted-foreground">A linha cinza que aparece depois do assunto na caixa de entrada.</p>
          </div>
        </div>
      )}

      <div>
        <p className="text-xs text-muted-foreground mb-1.5">
          Variáveis (clique para inserir no campo em que você estava). Para um texto reserva, escreva {'{{nome|amigo}}'}.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {variables.map((v) => (
            <button
              key={v.key}
              type="button"
              title={v.label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertVariable(v.key)}
              className="rounded-md border px-2 py-0.5 text-xs font-mono hover:bg-muted"
            >
              {`{{${v.key}}}`}
            </button>
          ))}
        </div>
        {hint && <p className="text-xs text-amber-600 mt-1">{hint}</p>}
      </div>

      {!subjectOnly && (
        <div className="space-y-3">
          {value.blocks.length === 0 && (
            <p className="text-sm text-muted-foreground rounded-lg border border-dashed p-4 text-center">
              Nenhum bloco ainda. Adicione um título, um texto e um botão.
            </p>
          )}
          {value.blocks.map((block, index) => {
            const meta = LABEL[block.type];
            const Icon = meta.icon;
            return (
              <div key={index} className="rounded-lg border bg-muted/20 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium flex items-center gap-2">
                    <Icon className="h-4 w-4 text-muted-foreground" />
                    {meta.label}
                  </p>
                  <div className="flex gap-0.5">
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => move(index, -1)} disabled={index === 0} aria-label="Subir">
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => move(index, 1)} disabled={index === value.blocks.length - 1} aria-label="Descer">
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => remove(index)} aria-label="Remover bloco">
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
                <BlockFields block={block} onPatch={(patch) => updateBlock(index, patch)} track={track} />
              </div>
            );
          })}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm">
                <Plus className="h-4 w-4 mr-1.5" />
                Adicionar bloco
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-72">
              <DropdownMenuLabel>Blocos</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {BLOCK_TYPES.map((b) => (
                <DropdownMenuItem key={b.type} onSelect={() => add(b.type)} className="items-start">
                  <b.icon className="h-4 w-4 mr-2 mt-0.5 text-muted-foreground" />
                  <div>
                    <p className="text-sm">{b.label}</p>
                    <p className="text-xs text-muted-foreground">{b.hint}</p>
                  </div>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </div>
  );
}

function BlockFields({
  block,
  onPatch,
  track,
}: {
  block: EmailBlock;
  onPatch: (patch: Partial<EmailBlock>) => void;
  track: (apply: (next: string) => void) => { onFocus: (e: React.FocusEvent<Field>) => void };
}) {
  switch (block.type) {
    case 'heading':
      return <Input value={block.text} placeholder="Título" onChange={(e) => onPatch({ text: e.target.value })} {...track((t) => onPatch({ text: t }))} />;
    case 'text':
      return (
        <Textarea
          rows={5}
          value={block.text}
          placeholder="Linha em branco separa parágrafos. **negrito** e links https:// funcionam."
          onChange={(e) => onPatch({ text: e.target.value })}
          {...track((t) => onPatch({ text: t }))}
        />
      );
    case 'image':
      return (
        <div className="grid gap-2 md:grid-cols-3">
          <Input className="md:col-span-3" value={block.url} placeholder="https://... (endereço da imagem)" onChange={(e) => onPatch({ url: e.target.value })} />
          <Input value={block.alt || ''} placeholder="Descrição (para leitores de tela)" onChange={(e) => onPatch({ alt: e.target.value })} />
          <Input className="md:col-span-2" value={block.href || ''} placeholder="Link ao clicar (opcional, https://...)" onChange={(e) => onPatch({ href: e.target.value })} />
        </div>
      );
    case 'button':
      return (
        <div className="grid gap-2 md:grid-cols-2">
          <Input value={block.label} placeholder="Texto do botão" onChange={(e) => onPatch({ label: e.target.value })} {...track((t) => onPatch({ label: t }))} />
          <Select value={block.target} onValueChange={(v) => onPatch({ target: v as typeof block.target })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {BUTTON_TARGETS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
            </SelectContent>
          </Select>
          {block.target === 'url' && (
            <Input className="md:col-span-2" value={block.url || ''} placeholder="https://..." onChange={(e) => onPatch({ url: e.target.value })} />
          )}
        </div>
      );
    case 'coupon':
      return (
        <div className="space-y-1">
          <Input value={block.title || ''} placeholder="Título acima do desconto (opcional)" onChange={(e) => onPatch({ title: e.target.value })} {...track((t) => onPatch({ title: t }))} />
          <p className="text-xs text-muted-foreground">Mostra o desconto, o código do cupom (se houver) e o prazo da oferta escolhida. Sem oferta válida, o e-mail é pulado.</p>
        </div>
      );
    case 'testimonial':
      return (
        <div className="grid gap-2">
          <Textarea rows={3} value={block.quote} placeholder="O que o lojista disse" onChange={(e) => onPatch({ quote: e.target.value })} {...track((t) => onPatch({ quote: t }))} />
          <Input value={block.author || ''} placeholder="Nome do lojista, nome da loja" onChange={(e) => onPatch({ author: e.target.value })} />
        </div>
      );
    case 'stores':
      return (
        <div className="space-y-2">
          <Input value={block.title || ''} placeholder="Título (opcional)" onChange={(e) => onPatch({ title: e.target.value })} />
          {block.items.map((item, i) => (
            <div key={i} className="grid gap-2 md:grid-cols-[1fr_1.4fr_1.4fr_auto]">
              <Input value={item.name} placeholder="Nome da loja" onChange={(e) => onPatch({ items: block.items.map((it, j) => (j === i ? { ...it, name: e.target.value } : it)) })} />
              <Input value={item.url} placeholder="https://vitrineturbo.com/loja" onChange={(e) => onPatch({ items: block.items.map((it, j) => (j === i ? { ...it, url: e.target.value } : it)) })} />
              <Input value={item.image_url || ''} placeholder="Logo https:// (opcional)" onChange={(e) => onPatch({ items: block.items.map((it, j) => (j === i ? { ...it, image_url: e.target.value } : it)) })} />
              <Button type="button" variant="ghost" size="icon" onClick={() => onPatch({ items: block.items.filter((_, j) => j !== i) })} aria-label="Remover loja">
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          {block.items.length < 6 && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onPatch({ items: [...block.items, { name: '', url: 'https://vitrineturbo.com/' }] })}>
              <Plus className="h-3.5 w-3.5 mr-1" /> Loja
            </Button>
          )}
        </div>
      );
    case 'summary':
      return <p className="text-xs text-muted-foreground">Visitas, visitantes, cliques no WhatsApp, pedidos e os 3 produtos mais vistos do mês anterior, da loja de cada lojista.</p>;
    case 'divider':
      return null;
  }
}
