'use client'

import { useCallback, useEffect, useState } from 'react'
import { validPremiumMoneyDigits } from '@/lib/premiumFieldPolicy'

interface MoneyInputProps {
  value?: number
  onChange: (numValue: number, formattedValue: string) => void
  className?: string
  placeholder?: string
  disabled?: boolean
  autoFocus?: boolean
  allowNegative?: boolean
  ariaLabel?: string
  selectOnFocus?: boolean
  id?: string
  required?: boolean
  invalid?: boolean
  error?: string
  describedBy?: string
  shake?: boolean
}

function formatMoney(value: number) {
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)
}

export default function MoneyInput({
  value = 0,
  onChange,
  className = '',
  placeholder = '0,00',
  disabled = false,
  autoFocus = false,
  allowNegative = false,
  ariaLabel = 'Valor em reais',
  selectOnFocus = false,
  id,
  required = false,
  invalid = false,
  error,
  describedBy,
  shake = false,
}: MoneyInputProps) {
  const [displayValue, setDisplayValue] = useState(formatMoney(value))
  const isInvalid = Boolean(invalid || error)
  const errorId = id && error ? `${id}-error` : undefined
  const ariaDescribedBy = [describedBy, errorId].filter(Boolean).join(' ') || undefined

  useEffect(() => {
    const safeValue = Number.isFinite(value) ? value : 0
    setDisplayValue(formatMoney(safeValue))
  }, [value])

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const input = e.target.value
      const negative =
        allowNegative &&
        input.trim().startsWith('-')

      // O valor visual é sempre derivado dos centavos digitados.
      let raw = input.replace(/\D/g, '')

      if (!raw) {
        const formatted = negative ? '-0,00' : '0,00'
        setDisplayValue(formatted)
        onChange(0, formatted)
        return
      }

      raw = raw.replace(/^0+/, '')

      if (!raw) {
        setDisplayValue('0,00')
        onChange(0, '0,00')
        return
      }

      if (raw.length === 1) raw = `00${raw}`
      if (raw.length === 2) raw = `0${raw}`

      // Limita a entrada a 15 digitos em centavos, dentro da precisao segura.
      if (!validPremiumMoneyDigits(raw)) return
      const absoluteValue = Number(raw) / 100
      const numValue =
        negative ? -absoluteValue : absoluteValue
      const formatted = `${
        negative ? '-' : ''
      }${formatMoney(absoluteValue)}`

      setDisplayValue(formatted)
      onChange(numValue, formatted)
    },
    [allowNegative, onChange]
  )

  return (
    <>
      <input
        id={id}
        type="text"
        inputMode={allowNegative ? 'text' : 'numeric'}
        enterKeyHint="done"
        autoComplete="off"
        spellCheck={false}
        value={displayValue}
        onChange={handleChange}
        data-premium-input="true"
        data-invalid={isInvalid ? 'true' : undefined}
        className={`border-0 outline-none ring-0 focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 ${shake ? 'dfl-field-shake' : ''} ${className}`}
        placeholder={placeholder}
        disabled={disabled}
        autoFocus={autoFocus}
        required={required}
        aria-required={required || undefined}
        aria-invalid={isInvalid || undefined}
        aria-describedby={ariaDescribedBy}
        aria-label={ariaLabel}
        onFocus={(event) => {
          if (selectOnFocus) event.currentTarget.select()
        }}
      />
      {error && (
        <p id={errorId} role="alert" className="app-field-error">
          {error}
        </p>
      )}
    </>
  )
}
