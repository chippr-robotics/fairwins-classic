// A refused network switch from the "Wrong Network" warning is said in place, not left as an
// unhandled rejection. Vitest fails the run on an unhandled rejection, so this also gates that.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import FriendMarketsModal from '../components/fairwins/FriendMarketsModal'

const account = '0x1234567890123456789012345678901234567890'
const switchNetwork = vi.fn(async () => {
  throw new Error('Please manually switch to Ethereum Classic in your wallet')
})

vi.mock('../hooks', () => ({
  useWallet: () => ({ isConnected: true, account, signer: {} }),
  useWeb3: () => ({ signer: {}, isCorrectNetwork: false, switchNetwork, chainId: 61 }),
}))
vi.mock('../hooks/useEncryption', () => ({
  useEncryption: () => ({ isInitialized: true, isInitializing: false }),
}))
vi.mock('../hooks/useFriendMarketCreation', () => ({ useFriendMarketCreation: () => ({ createFriendMarket: vi.fn() }) }))
vi.mock('../components/ui/AddressBookButton', () => ({ default: () => null }))
vi.mock('../components/ui/AddressInput', () => ({ default: () => null }))
vi.mock('../components/ui/AddressScreenNotice', () => ({ default: () => null }))
vi.mock('../hooks/useDex', () => ({ useDex: () => ({ tokens: { STABLE: { symbol: 'USC' }, WNATIVE: { symbol: 'WETC' }, NATIVE: { symbol: 'ETC' } } }) }))

describe('FriendMarketsModal: the network warning', () => {
  it('says why the switch did not happen', async () => {
    render(
      <MemoryRouter>
        <FriendMarketsModal isOpen onClose={() => {}} onCreate={() => {}} initialType="oneVsOne" />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Switch Network' }))
    expect(await screen.findByText(/Please manually switch to Ethereum Classic/)).toBeInTheDocument()
  })
})
